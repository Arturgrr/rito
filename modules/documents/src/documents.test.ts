import { agentDraftCreated, type DocumentsApi } from "@rito/contracts";
import type { TestDatabase } from "@rito/db/testing";
import type { ModuleInstance, RequestContext } from "@rito/module-kit";
import {
	asAgent,
	createModuleTestApp,
	recordingJobQueue,
	silentLogger,
	testContext,
} from "@rito/module-kit/testing";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import {
	createDocumentService,
	type DocumentService,
} from "./core/document-service.ts";
import {
	createTemplateService,
	type TemplateService,
} from "./core/template-service.ts";
import { documentsModule } from "./index.ts";
import {
	createDocumentsDatabase,
	fakeDeps,
	readZip,
	SECRET,
} from "./test-support.ts";

let database: TestDatabase;
let office: ReturnType<typeof fakeDeps>;
let templates: TemplateService;
let service: DocumentService;
let instance: ModuleInstance<DocumentsApi>;
let ctx: RequestContext;
let agent: RequestContext;

beforeAll(async () => {
	database = await createDocumentsDatabase();
});
afterAll(() => database?.close());
beforeEach(() => {
	const db = database.forModule("documents");
	office = fakeDeps();
	templates = createTemplateService({ db });
	service = createDocumentService({
		db,
		deps: office.deps,
		templates,
		now: () => new Date("2026-03-01T15:00:00Z"),
	});
	instance = documentsModule.create({
		db,
		deps: office.deps,
		env: documentsModule.env.parse({}),
		jobs: recordingJobQueue(),
		logger: silentLogger,
	});
	ctx = testContext();
	agent = asAgent(ctx);
});

const userId = () => (ctx.actor.kind === "user" ? ctx.actor.userId : "");
const draft = (as = ctx, extra: { caseId?: string; content?: string } = {}) =>
	service.create(as, { title: "Contestação", kind: "defense", ...extra });
const useTool = (name: string, input: unknown) => {
	const tool = instance.agentTools?.find((item) => item.name === name);
	if (!tool) throw new Error(`sem ferramenta ${name}`);
	return tool.run(agent, input);
};

test("um escritório não vê nem altera documento, versão ou modelo de outro", async () => {
	const { id } = await draft();
	const template = await templates.create(ctx, {
		name: "Procuração",
		kind: "power_of_attorney",
		content: "texto",
	});
	const other = testContext();
	const notFound = { code: "not_found" };
	await expect(service.get(other, id)).rejects.toMatchObject(notFound);
	await expect(
		service.addVersion(other, id, { baseVersion: 1, content: "x" }),
	).rejects.toMatchObject(notFound);
	await expect(service.approve(other, id, 1)).rejects.toMatchObject(notFound);
	await expect(service.remove(other, id)).rejects.toMatchObject(notFound);
	await expect(templates.get(other, template.id)).rejects.toMatchObject(
		notFound,
	);
	expect((await service.list(other, { page: 1, pageSize: 10 })).total).toBe(0);
});

test("toda ação crítica é recusada para agente de IA", async () => {
	const { id } = await draft();
	const template = await templates.create(ctx, {
		name: "M",
		kind: "other",
		content: "x",
	});
	const human = { code: "human_required" };
	const attempts: Promise<unknown>[] = [
		service.updateDetails(agent, id, { revision: 1, title: "Outro" }),
		service.approve(agent, id, 1),
		service.reopen(agent, id),
		service.recordFiling(agent, id, {
			filedOn: "2026-02-28",
			protocolNumber: "1",
		}),
		service.remove(agent, id),
		service.preview(agent, id),
		service.exportDocx(agent, id),
		templates.create(agent, { name: "N", kind: "other", content: "x" }),
		templates.update(agent, template.id, {
			name: "N",
			kind: "other",
			content: "x",
			revision: 1,
		}),
		templates.archive(agent, template.id),
	];
	for (const attempt of attempts) {
		await expect(attempt).rejects.toMatchObject(human);
	}
	expect((await service.get(ctx, id)).document).toMatchObject({
		status: "draft",
		title: "Contestação",
		revision: 1,
	});
});

test("o banco recusa agente aprovando e qualquer um mexendo em versão gravada", async () => {
	const { id } = await draft();
	const [version] = await database.asOwner<{ id: string }>(
		"select id from documents.document_versions where document_id = $1",
		[id],
	);
	const client = await database.pool.connect();
	const attempt = async (kind: string, query: string, values: unknown[]) => {
		await client.query("begin");
		try {
			await client.query("set local role rito_mod_documents");
			await client.query(
				"select set_config('app.tenant_id', $1, true), set_config('app.actor_kind', $2, true)",
				[ctx.tenantId, kind],
			);
			await client.query(query, values);
		} finally {
			await client.query("rollback");
		}
	};
	const approval = `insert into documents.document_approvals
		(tenant_id, document_id, version_id, field_values, approved_by_user_id) values ($1, $2, $3, '{}', $1)`;
	const approvalValues = [ctx.tenantId, id, version?.id];
	try {
		await expect(attempt("user", approval, approvalValues)).resolves.toBe(
			undefined,
		);
		await expect(attempt("agent", approval, approvalValues)).rejects.toThrow(
			/row-level security/,
		);
		for (const query of [
			"update documents.document_versions set content = 'x' where id = $1",
			"delete from documents.document_versions where id = $1",
		]) {
			await expect(attempt("user", query, [version?.id])).rejects.toThrow(
				/imutável/,
			);
		}
	} finally {
		client.release();
	}
});

test("salvar cria versão nova, guarda as antigas e recusa quem partiu de versão velha", async () => {
	const { id } = await draft(ctx, { content: "um" });
	await service.addVersion(ctx, id, { baseVersion: 1, content: "dois" });
	await expect(
		service.addVersion(ctx, id, { baseVersion: 1, content: "perdido" }),
	).rejects.toMatchObject({ code: "conflict", details: { latestVersion: 2 } });
	expect((await service.get(ctx, id)).content).toBe("dois");
	expect((await service.get(ctx, id, 1)).content).toBe("um");

	const race = await Promise.allSettled(
		["a", "b", "c", "d"].map((content) =>
			service.addVersion(ctx, id, { baseVersion: 2, content }),
		),
	);
	expect(race.filter((item) => item.status === "fulfilled")).toHaveLength(1);
	expect(await service.listVersions(ctx, id)).toHaveLength(3);
});

test("aprovar e salvar ao mesmo tempo nunca deixa versão nova depois da aprovada", async () => {
	for (let round = 0; round < 5; round++) {
		const { id } = await draft();
		await Promise.allSettled([
			service.approve(ctx, id, 1),
			service.addVersion(agent, id, { baseVersion: 1, content: "agente" }),
		]);
		const { document } = await service.get(ctx, id);
		expect([document.status, document.latestVersion.number]).toEqual(
			document.status === "approved" ? ["approved", 1] : ["draft", 2],
		);
	}
});

test("aprovado congela; reabrir permite corrigir; protocolado não volta", async () => {
	const { id } = await draft(ctx, { content: "texto" });
	const conflict = { code: "conflict" };
	await expect(service.approve(ctx, id, 2)).rejects.toMatchObject(conflict);
	await expect(
		service.recordFiling(ctx, id, {
			filedOn: "2026-02-28",
			protocolNumber: "1",
		}),
	).rejects.toMatchObject(conflict);

	await service.approve(ctx, id, 1);
	await expect(
		service.addVersion(ctx, id, { baseVersion: 1, content: "x" }),
	).rejects.toMatchObject(conflict);
	await expect(
		service.addVersion(agent, id, { baseVersion: 1, content: "x" }),
	).rejects.toMatchObject(conflict);
	await expect(
		service.updateDetails(ctx, id, { revision: 1, title: "Outro título" }),
	).rejects.toMatchObject(conflict);
	await expect(service.remove(ctx, id)).rejects.toMatchObject(conflict);

	await service.reopen(ctx, id);
	await service.addVersion(ctx, id, { baseVersion: 1, content: "corrigido" });
	await service.approve(ctx, id, 2);
	await expect(
		service.recordFiling(ctx, id, {
			filedOn: "2026-03-02",
			protocolNumber: "1",
		}),
	).rejects.toMatchObject({ code: "invalid_input" });
	await service.recordFiling(ctx, id, {
		filedOn: "2026-02-27",
		protocolNumber: "errado",
	});
	await service.recordFiling(ctx, id, {
		filedOn: "2026-02-28",
		protocolNumber: "2026.001",
	});
	expect((await service.get(ctx, id)).document).toMatchObject({
		status: "filed",
		approval: { version: 2 },
		filing: { filedOn: "2026-02-28", protocolNumber: "2026.001" },
	});
	await expect(service.reopen(ctx, id)).rejects.toMatchObject(conflict);
	const listed = await service.list(ctx, {
		status: "filed",
		page: 1,
		pageSize: 10,
	});
	expect(listed.items.map((item) => item.id)).toEqual([id]);
	expect(
		(await service.list(ctx, { status: "approved", page: 1, pageSize: 10 }))
			.total,
	).toBe(0);
});

test("modelo diz o que falta, não aprova incompleto e congela os dados na aprovação", async () => {
	const client = office.addClient({ occupation: null });
	const legalCase = office.addCase([client.id]);
	const template = await templates.create(ctx, {
		name: "Contestação",
		kind: "defense",
		content:
			"{{cliente.qualificacao}}, processo {{processo.numero}}. {{advogado.nome}}, {{advogado.oab}}. {{data.extenso}}",
	});
	const { id } = await service.create(ctx, {
		title: "Contestação",
		kind: "defense",
		caseId: legalCase.id,
		templateId: template.id,
	});
	const preview = await service.preview(ctx, id);
	expect(preview.missingFields).toEqual([
		{
			field: "cliente.qualificacao",
			label: "Qualificação completa do cliente",
			reason: "Falta no cadastro do cliente: profissão.",
		},
		expect.objectContaining({
			field: "advogado.nome",
			reason: "Nenhuma OAB cadastrada no escritório.",
		}),
		expect.objectContaining({ field: "advogado.oab" }),
	]);
	expect(preview.html).toContain('<mark class="missing-field"');
	await expect(service.approve(ctx, id, 1)).rejects.toMatchObject({
		code: "unprocessable",
		details: { missingFields: preview.missingFields },
	});

	client.occupation = "professora";
	office.addLawyer(userId());
	const complete = await service.preview(ctx, id);
	expect(complete.missingFields).toEqual([]);
	expect(complete.html).toContain(
		"Maria Exemplo, brasileira, solteira, professora, portador(a) do RG nº MG-12.345.678, inscrito(a) no CPF sob o nº 111.444.777-35",
	);
	expect(complete.html).toContain("0000001-23.2024.8.13.0024");
	expect(complete.html).toContain("OAB/MG 123.456. 1º de março de 2026");

	await service.approve(ctx, id, 1);
	client.name = "Nome Mudado";
	expect((await service.preview(ctx, id)).html).toBe(complete.html);
	const { data, fileName } = await service.exportDocx(ctx, id);
	expect(fileName).toBe("Contestação.docx");
	expect(readZip(data).get("word/document.xml")).toContain("Maria Exemplo");
});

test("com duas OABs ou dois clientes, pede para escolher em vez de adivinhar", async () => {
	const [first, second] = [office.addClient(), office.addClient()];
	const legalCase = office.addCase([first.id, second.id]);
	office.addLawyer(userId(), "MG");
	office.addLawyer(userId(), "SP");
	const { id } = await draft(ctx, {
		caseId: legalCase.id,
		content: "{{cliente.nome}} {{advogado.oab}}",
	});
	const { missingFields } = await service.preview(ctx, id);
	expect(missingFields.map(({ reason }) => reason)).toEqual([
		"O caso tem mais de um cliente. Escolha qual é o do documento.",
		"Há mais de uma OAB cadastrada. Escolha quem assina.",
	]);
	await service.updateDetails(ctx, id, {
		revision: 1,
		clientId: second.id,
		oabRegistrationId: office.registrations[1]?.id ?? null,
	});
	expect((await service.preview(ctx, id)).html).toContain("OAB/SP");
	await expect(
		service.updateDetails(ctx, id, { revision: 1, title: "Velho" }),
	).rejects.toMatchObject({ code: "conflict" });
	const stranger = office.addClient();
	await expect(
		service.updateDetails(ctx, id, { revision: 2, clientId: stranger.id }),
	).rejects.toMatchObject({ code: "unprocessable" });
});

test("agente cria do modelo e revisa sem nunca receber dado pessoal", async () => {
	const client = office.addClient();
	const legalCase = office.addCase([client.id]);
	const template = await templates.create(ctx, {
		name: "Inicial",
		kind: "initial_petition",
		content: `{{cliente.qualificacao}} contra Réu, CPF ${SECRET.formatted}.`,
	});
	const created = await useTool("create_document_draft", {
		title: "Inicial de cobrança",
		kind: "initial_petition",
		caseId: legalCase.id,
		templateId: template.id,
	});
	const { documentId } = created as { documentId: string };
	const read = (await useTool("get_document", { documentId })) as {
		content: string;
	};
	expect(read.content).toBe(
		"{{cliente.qualificacao}} contra Réu, CPF {{oculto.1}}.",
	);
	const added = await useTool("add_document_version", {
		documentId,
		baseVersion: 1,
		content: `${read.content} Pede deferimento.`,
	});
	for (const answer of [created, read, added]) {
		const text = JSON.stringify(answer);
		for (const secret of Object.values(SECRET)) {
			expect(text).not.toContain(secret);
		}
	}
	const { html } = await service.preview(ctx, documentId);
	expect(html).toContain(`Réu, CPF ${SECRET.formatted}. Pede deferimento.`);
	expect(html).toContain(SECRET.address);
	const versions = await service.listVersions(ctx, documentId);
	expect(versions.map(({ authorKind }) => authorKind)).toEqual([
		"agent",
		"agent",
	]);
	const events = await database.pendingEvents("documents");
	expect(
		events.find(
			(event) =>
				event.name === agentDraftCreated.name &&
				event.tenantId === ctx.tenantId,
		)?.payload,
	).toEqual({
		documentId,
		title: "Inicial de cobrança",
		caseId: legalCase.id,
	});
});

test("documento de caso sigiloso não existe para o agente", async () => {
	const legalCase = office.addCase([], { sealed: true });
	const { id } = await draft(ctx, { caseId: legalCase.id });
	const { id: open } = await draft();
	const notFound = { code: "not_found" };
	await expect(service.get(agent, id)).rejects.toMatchObject(notFound);
	await expect(service.listVersions(agent, id)).rejects.toMatchObject(notFound);
	await expect(
		service.addVersion(agent, id, { baseVersion: 1, content: "x" }),
	).rejects.toMatchObject(notFound);
	await expect(draft(agent, { caseId: legalCase.id })).rejects.toMatchObject(
		notFound,
	);
	const listed = await service.list(agent, { page: 1, pageSize: 10 });
	expect(listed.items.map((item) => item.id)).toEqual([open]);
	expect(listed.total).toBe(1);
	expect(await service.api.listByCase(agent, legalCase.id)).toEqual([]);
	expect(await service.api.listByCase(ctx, legalCase.id)).toMatchObject([
		{ id, status: "draft" },
	]);
});

test("agente lê texto longo em partes", async () => {
	const content = "palavra ".repeat(6_000).trim();
	const { id: documentId } = await draft(ctx, { content });
	let offset: number | null = 0;
	let read = "";
	while (offset !== null) {
		const part = (await useTool("get_document", { documentId, offset })) as {
			content: string;
			nextOffset: number | null;
		};
		expect(part.content.length).toBeLessThanOrEqual(20_000);
		read += part.content;
		offset = part.nextOffset;
	}
	expect(read).toBe(content);
});

test("modelo: nome repetido e alteração concorrente são conflito", async () => {
	const input = { name: "Recurso", kind: "appeal" as const, content: "a" };
	const created = await templates.create(ctx, input);
	await expect(
		templates.create(ctx, { ...input, name: "RECURSO" }),
	).rejects.toMatchObject({ code: "conflict" });
	await templates.update(ctx, created.id, {
		...input,
		content: "b",
		revision: 1,
	});
	await expect(
		templates.update(ctx, created.id, { ...input, content: "c", revision: 1 }),
	).rejects.toMatchObject({ code: "conflict" });
	expect((await templates.get(ctx, created.id)).content).toBe("b");
	await templates.archive(ctx, created.id);
	await expect(templates.get(ctx, created.id)).rejects.toMatchObject({
		code: "not_found",
	});
});

test("erro do banco não carrega o texto da peça", async () => {
	const broken = createDocumentService({
		db: database.forModule("documents"),
		deps: office.deps,
		templates,
	});
	const failure = await broken
		.create(
			{ ...ctx, tenantId: "não é uuid" },
			{ title: "Título", kind: "other", content: "segredo do cliente" },
		)
		.catch((error: unknown) => error);
	expect(String(failure)).not.toContain("segredo do cliente");
	expect(failure).toBeInstanceOf(Error);
});

test("rotas: cria, mostra, aprova e baixa o .docx", async () => {
	const app = await createModuleTestApp(instance, () => ctx);
	const created = await app.inject({
		method: "POST",
		url: "/",
		payload: { title: 'Peça "nº 1"', kind: "motion", content: "Olá" },
	});
	expect(created.statusCode).toBe(201);
	const { id } = created.json();
	const shown = await app.inject(`/${id}`);
	expect(shown.json()).toMatchObject({
		content: "Olá",
		document: { status: "draft", latestVersion: { authorKind: "user" } },
	});
	expect((await app.inject("/?status=draft")).json().total).toBe(1);
	const approved = await app.inject({
		method: "POST",
		url: `/${id}/approval`,
		payload: { version: 1 },
	});
	expect(approved.statusCode).toBe(204);
	const docx = await app.inject(`/${id}/docx`);
	expect(docx.statusCode).toBe(200);
	expect(docx.headers["content-disposition"]).toBe(
		`attachment; filename="Peca _n 1_.docx"; filename*=UTF-8''Pe%C3%A7a%20%22n%C2%BA%201%22.docx`,
	);
	expect(readZip(docx.rawPayload).get("word/document.xml")).toContain("Olá");
	expect((await app.inject("/fields")).json()).toContainEqual({
		field: "cliente.nome",
		label: "Nome do cliente",
	});
	await app.close();
});
