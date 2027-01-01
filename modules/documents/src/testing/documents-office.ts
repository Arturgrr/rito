import { fileURLToPath } from "node:url";
import { inflateRawSync } from "node:zlib";
import type {
	CaseSummary,
	ClientQualification,
	OabRegistration,
} from "@rito/contracts";
import { createTestDatabase, type TestDatabase } from "@rito/db/testing";
import { notFound, type RequestContext } from "@rito/module-kit";
import {
	asAgent,
	recordingJobQueue,
	silentLogger,
	testContext,
} from "@rito/module-kit/testing";
import { documentsModule } from "../index.ts";
import type { CreateDocumentInput } from "../usecases/documents/createDocument-usecase.ts";
import { createDocumentUseCases } from "../usecases/documents/index.ts";
import type { DocumentsDeps } from "../usecases/documents/links.ts";
import { createTemplateUseCases } from "../usecases/templates/index.ts";

export const createDocumentsDatabase = () =>
	createTestDatabase([
		{
			database: documentsModule.database,
			migrationsFolder: fileURLToPath(
				new URL("../../migrations", import.meta.url),
			),
		},
	]);

export const SECRET = {
	document: "11144477735",
	formatted: "111.444.777-35",
	identityCard: "MG-12.345.678",
	address: "Rua das Flores, 10, Belo Horizonte",
};

/** Contratos falsos com dados inventados. `sealed` esconde o caso dos agentes, como o módulo real faz. */
export function fakeDeps() {
	const sealed = new Set<string>();
	const cases = new Map<string, CaseSummary>();
	const clients = new Map<string, ClientQualification>();
	const registrations: OabRegistration[] = [];

	const visible = (ctx: RequestContext, id: string) => {
		if (ctx.actor.kind === "agent" && sealed.has(id)) return undefined;
		return cases.get(id);
	};
	const summary = ({ id, kind, name }: ClientQualification) => ({
		id,
		kind,
		name,
		maskedDocument: null,
		archived: false,
	});
	const unused = async () => {
		throw new Error("não usado neste módulo");
	};
	const deps: DocumentsDeps = {
		cases: {
			getByIds: async (ctx, ids) => ids.flatMap((id) => visible(ctx, id) ?? []),
			async require(ctx, id) {
				const found = visible(ctx, id);
				if (!found) throw notFound("Caso");
				return found;
			},
			search: unused,
			listByClient: unused,
			findProceedingByCnj: unused,
			listMonitoredProceedings: unused,
			markProceedingSealed: unused,
			appendMovements: unused,
		},
		clients: {
			getByIds: async (_ctx, ids) =>
				ids.flatMap((id) => {
					const found = clients.get(id);
					return found ? [summary(found)] : [];
				}),
			async require(_ctx, id) {
				const found = clients.get(id);
				if (!found) throw notFound("Cliente");
				return summary(found);
			},
			async getQualification(ctx, id) {
				if (ctx.actor.kind === "agent") throw new Error("vazou para agente");
				const found = clients.get(id);
				if (!found) throw notFound("Cliente");
				return found;
			},
			search: unused,
		},
		identity: {
			listActiveTenants: unused,
			getTenant: async (ctx) => ({
				id: ctx.tenantId,
				name: "Escritório Teste",
			}),
			listMembers: unused,
			listOabRegistrations: async () => registrations,
		},
	};
	return {
		deps,
		registrations,
		addClient(overrides: Partial<ClientQualification> = {}) {
			const client: ClientQualification = {
				id: crypto.randomUUID(),
				kind: "person",
				name: "Maria Exemplo",
				document: SECRET.document,
				identityCard: SECRET.identityCard,
				nationality: "brasileira",
				maritalStatus: "solteira",
				occupation: "professora",
				email: null,
				phone: null,
				address: SECRET.address,
				...overrides,
			};
			clients.set(client.id, client);
			return client;
		},
		addCase(clientIds: string[], options: { sealed?: boolean } = {}) {
			const id = crypto.randomUUID();
			const legalCase: CaseSummary = {
				id,
				title: "Ação de cobrança",
				area: "civil",
				status: "active",
				clientIds,
				proceedings: [
					{
						id: crypto.randomUUID(),
						caseId: id,
						cnjNumber: "00000012320248130024",
						courtCode: "TJMG",
						sealed: options.sealed ?? false,
						monitored: true,
					},
				],
			};
			cases.set(id, legalCase);
			if (options.sealed) sealed.add(id);
			return legalCase;
		},
		addLawyer(userId: string, state: OabRegistration["state"] = "MG") {
			registrations.push({
				id: crypto.randomUUID(),
				userId,
				lawyerName: "Ana Advogada",
				number: "123456",
				state,
			});
		},
	};
}

/** Um escritório novo, com uma pessoa e um agente dela. O relógio dos usecases marca 1º de março de 2026. */
export function setUpOffice(database: TestDatabase) {
	const db = database.forModule("documents");
	const office = fakeDeps();
	const templates = createTemplateUseCases({ db });
	const documents = createDocumentUseCases({
		db,
		contracts: office.deps,
		getTemplate: templates.getDocumentTemplate,
		logger: silentLogger,
		now: () => new Date("2026-03-01T15:00:00Z"),
	});
	const instance = documentsModule.create({
		db,
		deps: office.deps,
		env: documentsModule.env.parse({}),
		jobs: recordingJobQueue(),
		logger: silentLogger,
	});
	const ctx = testContext();
	const agent = asAgent(ctx);
	return {
		office,
		templates,
		documents,
		instance,
		ctx,
		agent,
		userId: ctx.actor.kind === "user" ? ctx.actor.userId : "",
		draft: (as = ctx, extra: Partial<CreateDocumentInput> = {}) =>
			documents.createDocument.execute(as, {
				title: "Contestação",
				kind: "defense",
				...extra,
			}),
		useTool(name: string, input: unknown) {
			const tool = instance.agentTools?.find((item) => item.name === name);
			if (!tool) throw new Error(`sem ferramenta ${name}`);
			return tool.run(agent, input);
		},
	};
}

/** Leitor mínimo de ZIP, para conferir o .docx por fora da biblioteca que o gerou. */
export function readZip(data: Buffer): Map<string, string> {
	const entries = new Map<string, string>();
	const end = data.lastIndexOf(Buffer.from("PK\x05\x06", "latin1"));
	if (end < 0) throw new Error("não é um ZIP");
	let at = data.readUInt32LE(end + 16);
	for (let left = data.readUInt16LE(end + 10); left > 0; left--) {
		const method = data.readUInt16LE(at + 10);
		const size = data.readUInt32LE(at + 20);
		const nameLength = data.readUInt16LE(at + 28);
		const local = data.readUInt32LE(at + 42);
		const name = data.toString("utf8", at + 46, at + 46 + nameLength);
		const start =
			local +
			30 +
			data.readUInt16LE(local + 26) +
			data.readUInt16LE(local + 28);
		const bytes = data.subarray(start, start + size);
		entries.set(
			name,
			(method === 8 ? inflateRawSync(bytes) : bytes).toString("utf8"),
		);
		at +=
			46 + nameLength + data.readUInt16LE(at + 30) + data.readUInt16LE(at + 32);
	}
	return entries;
}
