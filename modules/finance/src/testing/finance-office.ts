import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import type { CaseSummary, CasesApi, ClientsApi } from "@rito/contracts";
import { createTestDatabase, type TestDatabase } from "@rito/db/testing";
import { type AgentTool, notFound } from "@rito/module-kit";
import {
	createModuleTestApp,
	silentLogger,
	testContext,
} from "@rito/module-kit/testing";
import { afterAll, beforeAll, beforeEach, expect } from "vitest";
import { financeRoutes } from "../http/routes/finance.ts";
import { financeModule } from "../index.ts";
import { financeTools } from "../mcp/index.ts";
import {
	createFinanceUseCases,
	type FinanceUseCases,
} from "../usecases/index.ts";

const unused = () => Promise.reject(new Error("não usado pelo financeiro"));
const clientNames = new Map<string, string>();
const knownCases = new Map<string, CaseSummary>();
const sealedIds = new Set<string>();
/** Simula os módulos de clientes e casos fora do ar. */
const outage = { active: false };

export const clients: ClientsApi = {
	async getByIds(_ctx, ids) {
		if (outage.active) throw new Error("clients fora do ar");
		return ids.flatMap((id) => {
			const name = clientNames.get(id);
			if (!name) return [];
			return {
				id,
				name,
				kind: "person" as const,
				maskedDocument: null,
				archived: false,
			};
		});
	},
	async require(ctx, id) {
		const [found] = await clients.getByIds(ctx, [id]);
		if (!found) throw notFound("Cliente");
		return found;
	},
	getQualification: unused,
	search: unused,
};
/** O caso em `sealedIds` some para o agente, como manda o contrato. */
export const cases: CasesApi = {
	async getByIds(ctx, ids) {
		if (outage.active) throw new Error("cases fora do ar");
		return ids.flatMap((id) => {
			const hidden = ctx.actor.kind === "agent" && sealedIds.has(id);
			return hidden ? [] : (knownCases.get(id) ?? []);
		});
	},
	async require(ctx, id) {
		const [found] = await cases.getByIds(ctx, [id]);
		if (!found) throw notFound("Caso");
		return found;
	},
	search: unused,
	listByClient: unused,
	findProceedingByCnj: unused,
	listMonitoredProceedings: unused,
	markProceedingSealed: unused,
	appendMovements: unused,
};

function addClient(name = "Cliente de teste") {
	const id = randomUUID();
	clientNames.set(id, name);
	return id;
}
function addCase(clientId: string, title: string, sealed = false) {
	const id = randomUUID();
	knownCases.set(id, {
		id,
		title,
		area: "civil",
		status: "active",
		clientIds: [clientId],
		proceedings: [],
	});
	if (sealed) sealedIds.add(id);
	return id;
}

export const fixed = (amountCents: number, dueOn = "2026-03-20") => ({
	kind: "fixed",
	amountCents,
	dueOn,
});

/** Escritório novo a cada teste, com banco real e clientes e casos de mentira. Chame uma vez por arquivo. */
export function setupFinance() {
	let database: TestDatabase;
	let useCases: FinanceUseCases;
	let agentTools: AgentTool[];
	let app: Awaited<ReturnType<typeof createModuleTestApp>>;
	const routes: string[] = [];

	beforeAll(async () => {
		database = await createTestDatabase([
			{
				database: financeModule.database,
				migrationsFolder: fileURLToPath(
					new URL("../../migrations", import.meta.url),
				),
			},
		]);
		useCases = createFinanceUseCases({
			db: database.forModule("finance"),
			clients,
			cases,
			logger: silentLogger,
			now: () => office.now,
		});
		agentTools = financeTools(useCases);
		app = await createModuleTestApp(
			async (instance, options) => {
				instance.addHook("onRoute", ({ method, url }) => {
					if (method !== "HEAD") routes.push(`${method} ${url}`);
				});
				await financeRoutes(useCases)(instance, options);
			},
			() => office.ctx,
		);
	});
	afterAll(async () => {
		await app?.close();
		await database?.close();
	});
	beforeEach(() => {
		office.ctx = testContext();
		office.clientId = addClient();
		office.othersDown = false;
		// Meio-dia de 15 de março de 2026 em São Paulo.
		office.now = new Date("2026-03-15T15:00:00Z");
	});

	async function call(
		method: "GET" | "POST" | "PATCH",
		url: string,
		payload?: Record<string, unknown>,
	) {
		const response = await app.inject({ method, url, payload });
		return { status: response.statusCode, body: response.json() };
	}

	async function agree(
		terms: Record<string, unknown>,
		overrides: Record<string, unknown> = {},
	) {
		const { status, body } = await call("POST", "/agreements", {
			idempotencyKey: randomUUID(),
			clientId: office.clientId,
			description: "Ação de cobrança",
			terms,
			...overrides,
		});
		expect(status, JSON.stringify(body)).toBe(201);
		return body;
	}

	const pay = (
		installmentId: string,
		amountCents: number,
		receivedOn = "2026-03-15",
		idempotencyKey: string = randomUUID(),
	) =>
		call("POST", `/installments/${installmentId}/payments`, {
			idempotencyKey,
			amountCents,
			receivedOn,
			method: "pix",
		});

	const summary = async (month: string) =>
		(await call("GET", `/summary?month=${month}`)).body;

	function tool(name: string) {
		const found = agentTools.find((item) => item.name === name);
		if (!found) throw new Error(`ferramenta ${name} não existe`);
		return found;
	}

	const office = {
		/** Quem faz a chamada. O teste troca para outra pessoa ou outro escritório. */
		ctx: testContext(),
		clientId: "",
		now: new Date(),
		get othersDown() {
			return outage.active;
		},
		set othersDown(active: boolean) {
			outage.active = active;
		},
		get database() {
			return database;
		},
		get useCases() {
			return useCases;
		},
		get agentTools() {
			return agentTools;
		},
		routes,
		call,
		agree,
		pay,
		summary,
		tool,
		addClient,
		addCase,
	};
	return office;
}
