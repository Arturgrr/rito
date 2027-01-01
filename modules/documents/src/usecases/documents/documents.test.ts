import { documentReviewed } from "@rito/contracts";
import type { TestDatabase } from "@rito/db/testing";
import {
	createModuleTestApp,
	silentLogger,
	testContext,
} from "@rito/module-kit/testing";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import {
	createDocumentsDatabase,
	readZip,
	SECRET,
	setUpOffice,
} from "../../testing/documents-office.ts";
import { createDocumentUseCases } from "./index.ts";

let database: TestDatabase;
let office: ReturnType<typeof setUpOffice>["office"];
let templates: ReturnType<typeof setUpOffice>["templates"];
let documents: ReturnType<typeof setUpOffice>["documents"];
let instance: ReturnType<typeof setUpOffice>["instance"];
let ctx: ReturnType<typeof setUpOffice>["ctx"];
let agent: ReturnType<typeof setUpOffice>["agent"];
let draft: ReturnType<typeof setUpOffice>["draft"];

beforeAll(async () => {
	database = await createDocumentsDatabase();
});
afterAll(() => database?.close());
beforeEach(() => {
	({ office, templates, documents, instance, ctx, agent, draft } =
		setUpOffice(database));
});

test("um escritório não vê nem altera documento, versão ou modelo de outro", async () => {
	const { id } = await draft();
	const template = await templates.createDocumentTemplate.execute(ctx, {
		name: "Procuração",
		kind: "power_of_attorney",
		content: "texto",
	});
	const other = testContext();
	const notFound = { code: "not_found" };
	await expect(documents.getDocument.execute(other, id)).rejects.toMatchObject(
		notFound,
	);
	await expect(
		documents.addDocumentVersion.execute(other, id, {
			baseVersion: 1,
			content: "x",
		}),
	).rejects.toMatchObject(notFound);
	await expect(
		documents.approveDocument.execute(other, id, 1),
	).rejects.toMatchObject(notFound);
	await expect(
		documents.deleteDocument.execute(other, id),
	).rejects.toMatchObject(notFound);
	await expect(
		templates.getDocumentTemplate.execute(other, template.id),
	).rejects.toMatchObject(notFound);
	expect(
		(await documents.listDocuments.execute(other, { page: 1, pageSize: 10 }))
			.total,
	).toBe(0);
});

test("toda ação crítica é recusada para agente de IA", async () => {
	const { id } = await draft();
	const template = await templates.createDocumentTemplate.execute(ctx, {
		name: "M",
		kind: "other",
		content: "x",
	});
	const human = { code: "human_required" };
	const attempts: Promise<unknown>[] = [
		documents.updateDocument.execute(agent, id, {
			revision: 1,
			title: "Outro",
		}),
		documents.approveDocument.execute(agent, id, 1),
		documents.reopenDocument.execute(agent, id),
		documents.recordDocumentFiling.execute(agent, id, {
			filedOn: "2026-02-28",
			protocolNumber: "1",
		}),
		documents.deleteDocument.execute(agent, id),
		documents.previewDocument.execute(agent, id),
		documents.downloadDocumentDocx.execute(agent, id),
		templates.createDocumentTemplate.execute(agent, {
			name: "N",
			kind: "other",
			content: "x",
		}),
		templates.updateDocumentTemplate.execute(agent, template.id, {
			name: "N",
			kind: "other",
			content: "x",
			revision: 1,
		}),
		templates.archiveDocumentTemplate.execute(agent, template.id),
	];
	for (const attempt of attempts) {
		await expect(attempt).rejects.toMatchObject(human);
	}
	expect((await documents.getDocument.execute(ctx, id)).document).toMatchObject(
		{
			status: "draft",
			title: "Contestação",
			revision: 1,
		},
	);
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
	await documents.addDocumentVersion.execute(ctx, id, {
		baseVersion: 1,
		content: "dois",
	});
	await expect(
		documents.addDocumentVersion.execute(ctx, id, {
			baseVersion: 1,
			content: "perdido",
		}),
	).rejects.toMatchObject({ code: "conflict", details: { latestVersion: 2 } });
	expect((await documents.getDocument.execute(ctx, id)).content).toBe("dois");
	expect((await documents.getDocument.execute(ctx, id, 1)).content).toBe("um");

	const race = await Promise.allSettled(
		["a", "b", "c", "d"].map((content) =>
			documents.addDocumentVersion.execute(ctx, id, {
				baseVersion: 2,
				content,
			}),
		),
	);
	expect(race.filter((item) => item.status === "fulfilled")).toHaveLength(1);
	expect(await documents.listDocumentVersions.execute(ctx, id)).toHaveLength(3);
});

test("aprovar e salvar ao mesmo tempo nunca deixa versão nova depois da aprovada", async () => {
	for (let round = 0; round < 5; round++) {
		const { id } = await draft();
		await Promise.allSettled([
			documents.approveDocument.execute(ctx, id, 1),
			documents.addDocumentVersion.execute(agent, id, {
				baseVersion: 1,
				content: "agente",
			}),
		]);
		const { document } = await documents.getDocument.execute(ctx, id);
		expect([document.status, document.latestVersion.number]).toEqual(
			document.status === "approved" ? ["approved", 1] : ["draft", 2],
		);
	}
});

test("aprovado congela; reabrir permite corrigir; protocolado não volta", async () => {
	const { id } = await draft(ctx, { content: "texto" });
	const conflict = { code: "conflict" };
	await expect(
		documents.approveDocument.execute(ctx, id, 2),
	).rejects.toMatchObject(conflict);
	await expect(
		documents.recordDocumentFiling.execute(ctx, id, {
			filedOn: "2026-02-28",
			protocolNumber: "1",
		}),
	).rejects.toMatchObject(conflict);

	await documents.approveDocument.execute(ctx, id, 1);
	await expect(
		documents.addDocumentVersion.execute(ctx, id, {
			baseVersion: 1,
			content: "x",
		}),
	).rejects.toMatchObject(conflict);
	await expect(
		documents.addDocumentVersion.execute(agent, id, {
			baseVersion: 1,
			content: "x",
		}),
	).rejects.toMatchObject(conflict);
	await expect(
		documents.updateDocument.execute(ctx, id, {
			revision: 1,
			title: "Outro título",
		}),
	).rejects.toMatchObject(conflict);
	await expect(documents.deleteDocument.execute(ctx, id)).rejects.toMatchObject(
		conflict,
	);

	await documents.reopenDocument.execute(ctx, id);
	await documents.addDocumentVersion.execute(ctx, id, {
		baseVersion: 1,
		content: "corrigido",
	});
	await documents.approveDocument.execute(ctx, id, 2);
	await expect(
		documents.recordDocumentFiling.execute(ctx, id, {
			filedOn: "2026-03-02",
			protocolNumber: "1",
		}),
	).rejects.toMatchObject({ code: "invalid_input" });
	await documents.recordDocumentFiling.execute(ctx, id, {
		filedOn: "2026-02-27",
		protocolNumber: "errado",
	});
	await documents.recordDocumentFiling.execute(ctx, id, {
		filedOn: "2026-02-28",
		protocolNumber: "2026.001",
	});
	expect((await documents.getDocument.execute(ctx, id)).document).toMatchObject(
		{
			status: "filed",
			approval: { version: 2 },
			filing: { filedOn: "2026-02-28", protocolNumber: "2026.001" },
		},
	);
	await expect(documents.reopenDocument.execute(ctx, id)).rejects.toMatchObject(
		conflict,
	);
	const listed = await documents.listDocuments.execute(ctx, {
		status: "filed",
		page: 1,
		pageSize: 10,
	});
	expect(listed.items.map((item) => item.id)).toEqual([id]);
	expect(
		(
			await documents.listDocuments.execute(ctx, {
				status: "approved",
				page: 1,
				pageSize: 10,
			})
		).total,
	).toBe(0);
});

test("aprovar ou excluir avisa que o rascunho foi revisto; o que foi recusado não avisa", async () => {
	const approved = await draft();
	const deleted = await draft();
	const kept = await draft();
	await expect(
		documents.approveDocument.execute(ctx, kept.id, 2),
	).rejects.toMatchObject({
		code: "conflict",
	});
	await expect(
		documents.deleteDocument.execute(agent, kept.id),
	).rejects.toMatchObject({
		code: "human_required",
	});
	await documents.approveDocument.execute(ctx, approved.id, 1);
	await documents.deleteDocument.execute(ctx, deleted.id);
	const events = await database.pendingEvents("documents");
	expect(
		events
			.filter(
				(event) =>
					event.name === documentReviewed.name &&
					event.tenantId === ctx.tenantId,
			)
			.map(({ payload }) => payload),
	).toEqual([
		{ documentId: approved.id, outcome: "approved" },
		{ documentId: deleted.id, outcome: "deleted" },
	]);
});

test("busca não liga para acento, maiúscula nem ordem das palavras", async () => {
	await documents.createDocument.execute(ctx, {
		title: "Petição inicial 100%",
		kind: "motion",
	});
	const total = async (query: string) =>
		(
			await documents.listDocuments.execute(ctx, {
				page: 1,
				pageSize: 10,
				query,
			})
		).total;
	for (const query of ["peticao", "PETIÇÃO", "inicial peti", "100%"]) {
		expect(await total(query), query).toBe(1);
	}
	for (const query of ["contestacao", "peticao final", "1%0", "peti_ao"]) {
		expect(await total(query), query).toBe(0);
	}
});

test("mudar o título não confere de novo vínculo que não mudou", async () => {
	const client = office.addClient();
	const legalCase = office.addCase([client.id]);
	const { id } = await documents.createDocument.execute(ctx, {
		title: "Contestação",
		kind: "defense",
		caseId: legalCase.id,
		clientId: client.id,
	});
	legalCase.clientIds = [];
	const same = { caseId: legalCase.id, clientId: client.id };
	await documents.updateDocument.execute(ctx, id, {
		revision: 1,
		title: "Réplica",
	});
	await documents.updateDocument.execute(ctx, id, {
		revision: 2,
		title: "Tréplica",
		...same,
	});
	const refused = { code: "unprocessable" };
	const other = office.addCase([]);
	await expect(
		documents.updateDocument.execute(ctx, id, {
			revision: 3,
			caseId: other.id,
		}),
	).rejects.toMatchObject(refused);
	await expect(
		documents.updateDocument.execute(ctx, id, {
			revision: 3,
			proceedingId: other.proceedings[0]?.id ?? "",
		}),
	).rejects.toMatchObject(refused);
	await documents.updateDocument.execute(ctx, id, {
		revision: 3,
		clientId: null,
	});
	expect((await documents.getDocument.execute(ctx, id)).document.title).toBe(
		"Tréplica",
	);
});

test("nome do .docx mantém o título inteiro, mesmo com barra", async () => {
	const { id } = await documents.createDocument.execute(ctx, {
		title: "Contrato 12/2026",
		kind: "contract",
	});
	const app = await createModuleTestApp(instance.routes.documents, () => ctx);
	const docx = await app.inject(`/${id}/docx`);
	expect(docx.headers["content-disposition"]).toContain(
		'filename="Contrato 12-2026 (rascunho).docx"',
	);
	await app.close();
});

test("rotas: lista traz nome do caso e do cliente em uma consulta, e a prévia aceita texto não salvo", async () => {
	const client = office.addClient();
	const legalCase = office.addCase([client.id]);
	for (let index = 0; index < 3; index++) {
		await documents.createDocument.execute(ctx, {
			title: "Contestação",
			kind: "defense",
			caseId: legalCase.id,
			clientId: client.id,
		});
	}
	const { getByIds } = office.deps.cases;
	let calls = 0;
	office.deps.cases.getByIds = (...input) => {
		calls += 1;
		return getByIds(...input);
	};
	const app = await createModuleTestApp(instance.routes.documents, () => ctx);
	const listed = (await app.inject("/")).json();
	expect(listed.items).toHaveLength(3);
	expect(listed.items[0]).toMatchObject({
		caseTitle: "Ação de cobrança",
		clientName: "Maria Exemplo",
	});
	expect(calls).toBe(1);

	const preview = (payload: object) =>
		app.inject({ method: "POST", url: "/preview", payload });
	const full = await preview({
		content: `**{{cliente.nome}}**, CPF ${SECRET.formatted} <b>`,
		caseId: legalCase.id,
	});
	expect(full.statusCode, full.body).toBe(200);
	expect(full.json()).toEqual({
		html: `<p class="align-justify"><strong>Maria Exemplo</strong>, CPF ${SECRET.formatted} &lt;b&gt;</p>`,
		missingFields: [],
	});
	expect((await preview({ content: "{{cliente.nome}}" })).json()).toMatchObject(
		{
			missingFields: [{ field: "cliente.nome" }],
		},
	);
	expect((await preview({ content: "{{cliente.x}}" })).statusCode).toBe(400);
	await expect(
		documents.previewDocumentText.execute(agent, {
			content: "{{cliente.nome}}",
		}),
	).rejects.toMatchObject({ code: "human_required" });
	await app.close();
});

test("erro do banco não carrega o texto da peça", async () => {
	const broken = createDocumentUseCases({
		db: database.forModule("documents"),
		contracts: office.deps,
		getTemplate: templates.getDocumentTemplate,
		logger: silentLogger,
	});
	const failure = await broken.createDocument
		.execute(
			{ ...ctx, tenantId: "não é uuid" },
			{ title: "Título", kind: "other", content: "segredo do cliente" },
		)
		.catch((error: unknown) => error);
	expect(String(failure)).not.toContain("segredo do cliente");
	expect(failure).toBeInstanceOf(Error);
});

test("rotas: cria, mostra, aprova e baixa o .docx", async () => {
	const app = await createModuleTestApp(instance.routes.documents, () => ctx);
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
