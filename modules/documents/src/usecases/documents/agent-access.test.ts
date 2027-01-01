import { agentDraftCreated } from "@rito/contracts";
import type { TestDatabase } from "@rito/db/testing";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import {
	createDocumentsDatabase,
	readZip,
	SECRET,
	setUpOffice,
} from "../../testing/documents-office.ts";

let database: TestDatabase;
let office: ReturnType<typeof setUpOffice>["office"];
let templates: ReturnType<typeof setUpOffice>["templates"];
let documents: ReturnType<typeof setUpOffice>["documents"];
let ctx: ReturnType<typeof setUpOffice>["ctx"];
let agent: ReturnType<typeof setUpOffice>["agent"];
let draft: ReturnType<typeof setUpOffice>["draft"];
let useTool: ReturnType<typeof setUpOffice>["useTool"];

beforeAll(async () => {
	database = await createDocumentsDatabase();
});
afterAll(() => database?.close());
beforeEach(() => {
	({ office, templates, documents, ctx, agent, draft, useTool } =
		setUpOffice(database));
});

const readAsAgent = async (documentId: string, version?: number) =>
	(
		(await useTool("get_document", { documentId, version })) as {
			content: string;
		}
	).content;
const markersIn = (text: string) => text.match(/\{\{oculto\.[^}]+\}\}/g) ?? [];
const RG = SECRET.identityCard;

test("agente cria do modelo e revisa sem nunca receber dado pessoal", async () => {
	const client = office.addClient();
	const legalCase = office.addCase([client.id]);
	const template = await templates.createDocumentTemplate.execute(ctx, {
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
	expect(read.content).toMatch(
		/^\{\{cliente\.qualificacao\}\} contra Réu, CPF \{\{oculto\.[0-9a-z]+\}\}\.$/,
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
	const { html } = await documents.previewDocument.execute(ctx, documentId);
	expect(html).toContain(`Réu, CPF ${SECRET.formatted}. Pede deferimento.`);
	expect(html).toContain(SECRET.address);
	const versions = await documents.listDocumentVersions.execute(
		ctx,
		documentId,
	);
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
	await expect(documents.getDocument.execute(agent, id)).rejects.toMatchObject(
		notFound,
	);
	await expect(
		documents.listDocumentVersions.execute(agent, id),
	).rejects.toMatchObject(notFound);
	await expect(
		documents.addDocumentVersion.execute(agent, id, {
			baseVersion: 1,
			content: "x",
		}),
	).rejects.toMatchObject(notFound);
	await expect(draft(agent, { caseId: legalCase.id })).rejects.toMatchObject(
		notFound,
	);
	const listed = await documents.listDocuments.execute(agent, {
		page: 1,
		pageSize: 10,
	});
	expect(listed.items.map((item) => item.id)).toEqual([open]);
	expect(listed.total).toBe(1);
	expect(
		await documents.listDocumentsByCase.execute(agent, legalCase.id),
	).toEqual([]);
	expect(
		await documents.listDocumentsByCase.execute(ctx, legalCase.id),
	).toMatchObject([{ id, status: "draft" }]);
});

test("agente não recupera dado oculto mudando o que está em volta do marcador", async () => {
	const { id } = await draft(ctx, {
		content: `CPF ${SECRET.formatted}, RG ${RG}. Portadora de ${RG}.`,
	});
	const [cpf, rg, again] = markersIn(await readAsAgent(id));
	expect(again).toBe(rg);
	const probe = `7${cpf}7 e Portadora de ${rg}, 12.345.678-${cpf}${rg}`;
	await useTool("add_document_version", {
		documentId: id,
		baseVersion: 1,
		content: probe,
	});
	expect(await readAsAgent(id)).toBe(probe);

	// A pessoa vê os valores e salva o texto como está na tela: continua oculto para o agente.
	const { content } = await documents.getDocument.execute(ctx, id);
	expect(content).toBe(
		`7${SECRET.formatted}7 e Portadora de ${RG}, 12.345.678-${SECRET.formatted}${RG}`,
	);
	await documents.addDocumentVersion.execute(ctx, id, {
		baseVersion: 2,
		content: `${content} Fim. RG 1234567`,
	});
	const saved = await readAsAgent(id);
	expect(saved.replace(/\{\{oculto\.\w+\}\}/g, "#")).toBe(
		"7#7 e Portadora de #, 12.345.678-## Fim. RG #",
	);
	for (const secret of [SECRET.formatted, RG, "777-35", "345.678-1", "1234567"])
		expect(saved).not.toContain(secret);
	expect((await documents.getDocument.execute(ctx, id)).content).toBe(
		`${content} Fim. RG 1234567`,
	);
});

test("valor que já foi oculto some também das versões antigas, do título e da nota", async () => {
	const { id } = await documents.createDocument.execute(ctx, {
		title: "Contestação de 1234567",
		kind: "defense",
		content: "Portadora de 1234567 e 1.234.567",
	});
	await documents.addDocumentVersion.execute(ctx, id, {
		baseVersion: 1,
		content: "RG 1234567, ou 1.234.567",
		note: "corrigi 1234567",
	});
	for (const version of [1, 2, undefined]) {
		const answer = JSON.stringify(
			await useTool("get_document", { documentId: id, version }),
		);
		expect(answer).not.toContain("1234567");
		expect(answer).not.toContain("1.234.567");
	}
	expect(JSON.stringify(await useTool("list_documents", {}))).not.toContain(
		"1234567",
	);
	const page = { page: 1, pageSize: 10 };
	for (const answer of [
		await documents.getDocument.execute(agent, id),
		await documents.listDocuments.execute(agent, page),
	]) {
		expect(JSON.stringify(answer)).not.toContain("1234567");
	}
	expect(
		JSON.stringify(await documents.listDocumentVersions.execute(agent, id)),
	).not.toContain("1234567");
	expect((await documents.getDocument.execute(ctx, id, 1)).content).toContain(
		"1234567",
	);
});

test("agente que chuta um valor não descobre se acertou", async () => {
	const { id } = await draft(ctx, {
		content: `CPF ${SECRET.formatted}, RG 7654321`,
	});
	const [cpf] = markersIn(await readAsAgent(id));
	await useTool("add_document_version", {
		documentId: id,
		baseVersion: 1,
		content: `${cpf}. Chute: ${SECRET.formatted}, 529.982.247-25, 7654321, 7654322`,
	});
	const read = await readAsAgent(id);
	const [kept, ...guesses] = markersIn(read);
	expect(kept).toBe(cpf);
	expect(guesses).toHaveLength(2);
	expect(guesses).not.toContain(cpf);
	expect(read).toContain("7654321, 7654322");
});

test("chute do agente não é confirmado nem depois que uma pessoa salva", async () => {
	const RIGHT = "7654321";
	const { id } = await draft(ctx, {
		content: `CPF ${SECRET.formatted}, RG ${RIGHT}`,
	});
	const original = await readAsAgent(id);
	const guesses = `Chutes: ${SECRET.formatted}, 529.982.247-25, ${RIGHT}, 7654322`;
	await useTool("add_document_version", {
		documentId: id,
		baseVersion: 1,
		content: `${original}. ${guesses}`,
	});
	let seen = markersIn(await readAsAgent(id));
	for (const baseVersion of [2, 3]) {
		const { content } = await documents.getDocument.execute(ctx, id);
		expect(content).toContain(guesses);
		await documents.addDocumentVersion.execute(ctx, id, {
			baseVersion,
			content: `${content} Revisado.`,
		});
		const read = await readAsAgent(id);
		const markers = markersIn(read);
		// Todos diferentes entre si e dos de antes, e o que estava à vista continua à vista.
		expect(new Set([...markers, ...seen]).size).toBe(8);
		expect(markers).toHaveLength(4);
		expect(read).toContain(`, ${RIGHT}, 7654322`);
		expect(read.split("Chutes")[0]).not.toContain(RIGHT);
		seen = markers;
	}
	for (const version of [1, 2, 3]) {
		expect(await readAsAgent(id, version)).not.toContain("versao-antiga");
	}
	expect((await documents.getDocument.execute(ctx, id)).content).toContain(
		guesses,
	);
});

test("sem agente no documento, salvar de novo mantém os marcadores", async () => {
	const { id } = await draft(ctx, { content: `CPF ${SECRET.formatted}` });
	const before = markersIn(await readAsAgent(id));
	await documents.addDocumentVersion.execute(ctx, id, {
		baseVersion: 1,
		content: `Ana, CPF ${SECRET.formatted}`,
	});
	expect(markersIn(await readAsAgent(id))).toEqual(before);
});

test("marcador fica com a pessoa certa quando outra versão troca os dados", async () => {
	const other = "529.982.247-25";
	const { id } = await draft(ctx, { content: `Ana, CPF ${SECRET.formatted}` });
	const [ana] = markersIn(await readAsAgent(id));
	await documents.addDocumentVersion.execute(ctx, id, {
		baseVersion: 1,
		content: `Bruno, CPF ${other}`,
	});
	await useTool("add_document_version", {
		documentId: id,
		baseVersion: 2,
		content: `Ana, CPF ${ana}`,
	});
	expect((await documents.getDocument.execute(ctx, id)).content).toBe(
		`Ana, CPF ${SECRET.formatted}`,
	);
});

test("marcador inventado ou de outro documento é recusado com explicação", async () => {
	const { id: first } = await draft(ctx, {
		content: `CPF ${SECRET.formatted}`,
	});
	const { id: second } = await draft(ctx, { content: "CPF 529.982.247-25" });
	const [foreign] = markersIn(await readAsAgent(first));
	for (const marker of [foreign, "{{oculto.1}}", "{{ oculto.zzz }}"]) {
		const refused = {
			code: "invalid_input",
			message: expect.stringContaining("não é deste documento"),
		};
		await expect(
			useTool("add_document_version", {
				documentId: second,
				baseVersion: 1,
				content: `CPF ${marker}`,
			}),
		).rejects.toMatchObject(refused);
		await expect(
			useTool("create_document_draft", {
				title: "Outro",
				kind: "other",
				content: `CPF ${marker}`,
			}),
		).rejects.toMatchObject(refused);
	}
	expect(
		(await documents.getDocument.execute(ctx, second)).document.latestVersion
			.number,
	).toBe(1);
});

test("aprovação e .docx saem com os valores, nunca com o marcador", async () => {
	const { id } = await draft(ctx, { content: `CPF ${SECRET.formatted}` });
	await useTool("add_document_version", {
		documentId: id,
		baseVersion: 1,
		content: `${await readAsAgent(id)}. Fim`,
	});
	await documents.approveDocument.execute(ctx, id, 2);
	expect((await documents.previewDocument.execute(ctx, id)).html).toContain(
		`CPF ${SECRET.formatted}. Fim`,
	);
	const { data } = await documents.downloadDocumentDocx.execute(ctx, id);
	const text = readZip(data).get("word/document.xml");
	expect(text).toContain(SECRET.formatted);
	expect(text).not.toContain("oculto");
});

test("busca do agente não confirma dígito de dado oculto no título", async () => {
	await documents.createDocument.execute(ctx, {
		title: `Contestação de ${SECRET.formatted}`,
		kind: "defense",
	});
	const page = { page: 1, pageSize: 10 };
	for (const query of ["111", "11", SECRET.formatted, "777-35"]) {
		expect(
			(await documents.listDocuments.execute(ctx, { ...page, query })).total,
		).toBe(1);
		expect(await useTool("list_documents", { query })).toMatchObject({
			total: 0,
		});
	}
	expect(
		await useTool("list_documents", { query: "contestacao" }),
	).toMatchObject({ total: 1 });
	expect(
		await documents.listDocumentsByCase.execute(agent, crypto.randomUUID()),
	).toEqual([]);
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
