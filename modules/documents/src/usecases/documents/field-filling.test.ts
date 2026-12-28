import type { TestDatabase } from "@rito/db/testing";
import { silentLogger } from "@rito/module-kit/testing";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import {
	createDocumentsDatabase,
	readZip,
	setUpOffice,
} from "../../testing/documents-office.ts";
import { createDocumentUseCases } from "./index.ts";

let database: TestDatabase;
let office: ReturnType<typeof setUpOffice>["office"];
let templates: ReturnType<typeof setUpOffice>["templates"];
let documents: ReturnType<typeof setUpOffice>["documents"];
let ctx: ReturnType<typeof setUpOffice>["ctx"];
let userId: ReturnType<typeof setUpOffice>["userId"];
let draft: ReturnType<typeof setUpOffice>["draft"];

beforeAll(async () => {
	database = await createDocumentsDatabase();
});
afterAll(() => database?.close());
beforeEach(() => {
	({ office, templates, documents, ctx, userId, draft } =
		setUpOffice(database));
});

test("modelo diz o que falta, não aprova incompleto e congela os dados na aprovação", async () => {
	const client = office.addClient({ occupation: null });
	const legalCase = office.addCase([client.id]);
	const template = await templates.createDocumentTemplate.execute(ctx, {
		name: "Contestação",
		kind: "defense",
		content:
			"{{cliente.qualificacao}}, processo {{processo.numero}}. {{advogado.nome}}, {{advogado.oab}}. {{data.extenso}}",
	});
	const { id } = await documents.createDocument.execute(ctx, {
		title: "Contestação",
		kind: "defense",
		caseId: legalCase.id,
		templateId: template.id,
	});
	const preview = await documents.previewDocument.execute(ctx, id);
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
	await expect(
		documents.approveDocument.execute(ctx, id, 1),
	).rejects.toMatchObject({
		code: "unprocessable",
		details: { missingFields: preview.missingFields },
	});

	client.occupation = "professora";
	office.addLawyer(userId);
	const complete = await documents.previewDocument.execute(ctx, id);
	expect(complete.missingFields).toEqual([]);
	expect(complete.html).toContain(
		"Maria Exemplo, brasileira, solteira, professora, portador(a) do RG nº MG-12.345.678, inscrito(a) no CPF sob o nº 111.444.777-35",
	);
	expect(complete.html).toContain("0000001-23.2024.8.13.0024");
	expect(complete.html).toContain("OAB/MG 123.456. 1º de março de 2026");

	await documents.approveDocument.execute(ctx, id, 1);
	client.name = "Nome Mudado";
	expect((await documents.previewDocument.execute(ctx, id)).html).toBe(
		complete.html,
	);
	const { data, fileName } = await documents.downloadDocumentDocx.execute(
		ctx,
		id,
	);
	expect(fileName).toBe("Contestação.docx");
	expect(readZip(data).get("word/document.xml")).toContain("Maria Exemplo");
});

test("com duas OABs ou dois clientes, pede para escolher em vez de adivinhar", async () => {
	const [first, second] = [office.addClient(), office.addClient()];
	const legalCase = office.addCase([first.id, second.id]);
	office.addLawyer(userId, "MG");
	office.addLawyer(userId, "SP");
	const { id } = await draft(ctx, {
		caseId: legalCase.id,
		content: "{{cliente.nome}} {{advogado.oab}}",
	});
	const { missingFields } = await documents.previewDocument.execute(ctx, id);
	expect(missingFields.map(({ reason }) => reason)).toEqual([
		"O caso tem mais de um cliente. Escolha qual é o do documento.",
		"Há mais de uma OAB cadastrada. Escolha quem assina.",
	]);
	await documents.updateDocument.execute(ctx, id, {
		revision: 1,
		clientId: second.id,
		oabRegistrationId: office.registrations[1]?.id ?? null,
	});
	expect((await documents.previewDocument.execute(ctx, id)).html).toContain(
		"OAB/SP",
	);
	await expect(
		documents.updateDocument.execute(ctx, id, { revision: 1, title: "Velho" }),
	).rejects.toMatchObject({ code: "conflict" });
	const stranger = office.addClient();
	await expect(
		documents.updateDocument.execute(ctx, id, {
			revision: 2,
			clientId: stranger.id,
		}),
	).rejects.toMatchObject({ code: "unprocessable" });
});

test("cadastro fora do ar: prévia e .docx saem com o campo pendente, e não dá para aprovar", async () => {
	const client = office.addClient();
	const legalCase = office.addCase([client.id]);
	office.addLawyer(userId);
	const { id } = await draft(ctx, {
		caseId: legalCase.id,
		content:
			"{{cliente.nome}} {{caso.titulo}} {{processo.numero}} {{advogado.nome}} {{escritorio.nome}} {{data.hoje}}",
	});
	const complete = office.deps;
	const reason = expect.stringContaining("Não foi possível consultar agora");
	const down = async () => {
		throw new Error("fora do ar");
	};
	for (const [name, fields] of [
		["clients", ["cliente.nome"]],
		["cases", ["cliente.nome", "caso.titulo", "processo.numero"]],
		["identity", ["advogado.nome", "escritorio.nome"]],
	] as const) {
		const broken = createDocumentUseCases({
			db: database.forModule("documents"),
			contracts: {
				...complete,
				[name]: new Proxy(complete[name], { get: () => down }),
			},
			getTemplate: templates.getDocumentTemplate,
			logger: silentLogger,
		});
		const preview = await broken.previewDocument.execute(ctx, id);
		expect(preview.missingFields).toEqual(
			fields.map((field) => expect.objectContaining({ field, reason })),
		);
		const { data } = await broken.downloadDocumentDocx.execute(ctx, id);
		expect(readZip(data).get("word/document.xml")).toContain("[PREENCHER:");
		await expect(
			broken.approveDocument.execute(ctx, id, 1),
		).rejects.toMatchObject({
			code: "unprocessable",
		});
		const listed = await broken.listDocuments.execute(ctx, {
			page: 1,
			pageSize: 10,
		});
		expect(listed.total).toBe(1);
	}
	expect(
		(await documents.previewDocument.execute(ctx, id)).missingFields,
	).toEqual([]);
});
