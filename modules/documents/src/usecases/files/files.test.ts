import { createHash } from "node:crypto";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { buffer } from "node:stream/consumers";
import {
	DeleteObjectCommand,
	GetObjectCommand,
	HeadBucketCommand,
	PutObjectCommand,
} from "@aws-sdk/client-s3";
import type { ModuleDb } from "@rito/db";
import type { TestDatabase } from "@rito/db/testing";
import { type RequestContext, sleep, systemContext } from "@rito/module-kit";
import {
	asAgent,
	createModuleTestApp,
	recordingJobQueue,
	silentLogger,
	testContext,
} from "@rito/module-kit/testing";
import {
	afterAll,
	afterEach,
	beforeAll,
	beforeEach,
	expect,
	test,
} from "vitest";
import { documentsRoutes } from "../../http/routes/documents.ts";
import { documentsModule } from "../../index.ts";
import { createLocalStorage } from "../../providers/local-storage-provider.ts";
import {
	createS3Storage,
	type S3Sender,
} from "../../providers/s3-storage-provider.ts";
import {
	type FileStorage,
	newObjectKey,
} from "../../providers/storage-provider.ts";
import {
	createDocumentsDatabase,
	fakeDeps,
} from "../../testing/documents-office.ts";
import { createDocumentUseCases } from "../documents/index.ts";
import { renderDocx } from "../documents/render-docx.ts";
import { createTemplateUseCases } from "../templates/index.ts";
import { safeFileName } from "./file-name.ts";
import { createFileUseCases } from "./index.ts";

const PDF = Buffer.from("%PDF-1.7\nconteúdo de teste\n%%EOF");

let database: TestDatabase;
let directory: string;
let ctx: RequestContext;
let office: ReturnType<typeof fakeDeps>;
let clientId: string;

beforeAll(async () => {
	database = await createDocumentsDatabase();
});
afterAll(() => database?.close());
beforeEach(async () => {
	directory = await mkdtemp(join(tmpdir(), "rito-test-"));
	ctx = testContext();
	office = fakeDeps();
	clientId = office.addClient().id;
});
afterEach(() => rm(directory, { recursive: true, force: true }));

const build = (
	options: {
		db?: ModuleDb;
		storage?: FileStorage | null;
		maxFileBytes?: number;
		now?: () => Date;
	} = {},
) =>
	createFileUseCases({
		db: database.forModule("documents"),
		contracts: office.deps,
		logger: silentLogger,
		storage: createLocalStorage(directory),
		...options,
	});
const input = (name: string, data: Buffer) => ({
	caseId: null,
	clientId,
	name,
	source: Readable.from([data]),
});
const stored = async () =>
	(await readdir(directory, { recursive: true, withFileTypes: true })).filter(
		(entry) => entry.isFile(),
	);

test("guarda, lista, baixa e exclui um arquivo, só dentro do escritório", async () => {
	const service = build();
	const file = await service.uploadFile.execute(
		ctx,
		input("../../etc/contrato.pdf", PDF),
	);
	expect(file).toMatchObject({
		name: "contrato.pdf",
		mediaType: "application/pdf",
		sizeBytes: PDF.length,
		sha256: createHash("sha256").update(PDF).digest("hex"),
	});
	const { content } = await service.downloadFile.execute(ctx, file.id);
	expect(await buffer(content)).toEqual(PDF);

	const other = testContext();
	const notFound = { code: "not_found" };
	await expect(
		service.downloadFile.execute(other, file.id),
	).rejects.toMatchObject(notFound);
	await expect(
		service.deleteFile.execute(other, file.id),
	).rejects.toMatchObject(notFound);
	expect(
		(await service.listFiles.execute(other, { page: 1, pageSize: 10 })).total,
	).toBe(0);

	await service.deleteFile.execute(ctx, file.id);
	await expect(
		service.downloadFile.execute(ctx, file.id),
	).rejects.toMatchObject(notFound);
	expect(
		(await service.listFiles.execute(ctx, { page: 1, pageSize: 10 })).total,
	).toBe(0);
	expect(await stored()).toHaveLength(1);
});

const DAY = 24 * 60 * 60 * 1000;
const purgeState = () =>
	database.asOwner(
		"select id, purged_at is not null as purged from documents.files where tenant_id = $1 order by created_at",
		[ctx.tenantId],
	);

test("arquivo excluído há mais de 30 dias perde os bytes e fica marcado; o resto fica", async () => {
	let now = new Date();
	const service = build({ now: () => now });
	const old = await service.uploadFile.execute(ctx, input("antigo.pdf", PDF));
	const recent = await service.uploadFile.execute(
		ctx,
		input("recente.pdf", PDF),
	);
	const active = await service.uploadFile.execute(
		ctx,
		input("em-uso.pdf", PDF),
	);
	await service.deleteFile.execute(ctx, old.id);
	now = new Date(now.getTime() + 29 * DAY);
	await service.deleteFile.execute(ctx, recent.id);
	const system = systemContext(ctx.tenantId, "purge-deleted-files");
	await service.purgeDeletedFiles.execute(system);
	expect(await stored()).toHaveLength(3);

	now = new Date(now.getTime() + DAY);
	await service.purgeDeletedFiles.execute(
		systemContext(crypto.randomUUID(), "outro"),
	);
	expect(await stored()).toHaveLength(3);
	await service.purgeDeletedFiles.execute(system);
	await service.purgeDeletedFiles.execute(system);
	expect(await stored()).toHaveLength(2);
	expect(await purgeState()).toEqual([
		{ id: old.id, purged: true },
		{ id: recent.id, purged: false },
		{ id: active.id, purged: false },
	]);
	const { content } = await service.downloadFile.execute(ctx, active.id);
	expect(await buffer(content)).toEqual(PDF);
	await expect(
		service.purgeDeletedFiles.execute(asAgent(ctx)),
	).rejects.toMatchObject({
		code: "human_required",
	});
});

test("falha ao apagar um arquivo não impede os outros, aparece como erro e é tentada de novo", async () => {
	let now = new Date();
	const local = createLocalStorage(directory);
	let failures = 1;
	const service = build({
		now: () => now,
		storage: {
			...local,
			async delete(key) {
				if (failures-- > 0) throw new Error("armazenamento fora");
				await local.delete(key);
			},
		},
	});
	for (const name of ["a.pdf", "b.pdf"]) {
		const file = await service.uploadFile.execute(ctx, input(name, PDF));
		await service.deleteFile.execute(ctx, file.id);
	}
	now = new Date(now.getTime() + 31 * DAY);
	const system = systemContext(ctx.tenantId, "purge-deleted-files");
	await expect(service.purgeDeletedFiles.execute(system)).rejects.toThrow(
		/1 arquivo/,
	);
	expect(await stored()).toHaveLength(1);
	await build({ now: () => now, storage: null }).purgeDeletedFiles.execute(
		system,
	);
	expect((await purgeState()).filter((row) => row.purged)).toHaveLength(1);
	await service.purgeDeletedFiles.execute(system);
	expect(await stored()).toHaveLength(0);
	expect((await purgeState()).every((row) => row.purged)).toBe(true);
});

test("agente de IA não lista, envia, baixa nem exclui arquivo", async () => {
	const service = build();
	const file = await service.uploadFile.execute(ctx, input("a.pdf", PDF));
	const agent = asAgent(ctx);
	for (const attempt of [
		service.listFiles.execute(agent, { page: 1, pageSize: 10 }),
		service.uploadFile.execute(agent, input("b.pdf", PDF)),
		service.downloadFile.execute(agent, file.id),
		service.deleteFile.execute(agent, file.id),
	]) {
		await expect(attempt).rejects.toMatchObject({ code: "human_required" });
	}
});

test("recusa arquivo disfarçado, com macro, sem tipo aceito, vazio ou grande demais", async () => {
	const service = build({ maxFileBytes: 200_000 });
	const docx = await renderDocx({
		title: "x",
		content: "x",
		values: {},
		draft: false,
	});
	// Mesmo tamanho de nome, para o índice do ZIP continuar válido.
	const withMacro = Buffer.from(
		docx
			.toString("latin1")
			.replaceAll("word/settings.xml", "wd/vbaProject.bin"),
		"latin1",
	);
	const refused: [string, Buffer][] = [
		["programa.pdf", Buffer.from("MZ\x90\x00 isto é um programa")],
		["pagina.pdf", Buffer.from("<html><script>alert(1)</script></html>")],
		["foto.png", PDF],
		["planilha.xlsx", docx],
		["macro.docx", withMacro],
		["solto.docx", Buffer.from("PK\x03\x04 não é um zip de verdade")],
		["pagina.html", Buffer.from("<html></html>")],
		["contrato.pdf.exe", PDF],
		["sem-extensao", PDF],
		["vazio.pdf", Buffer.alloc(0)],
		["grande.pdf", Buffer.concat([PDF, Buffer.alloc(200_000)])],
	];
	for (const [name, data] of refused) {
		await expect(
			service.uploadFile.execute(ctx, input(name, data)),
			name,
		).rejects.toMatchObject({ code: "invalid_input" });
	}
	expect(await stored()).toHaveLength(0);
	const accepted = await service.uploadFile.execute(
		ctx,
		input("Peça.DOCX", docx),
	);
	expect(accepted.mediaType).toContain("wordprocessingml");
});

test("exige vínculo com caso ou cliente do próprio escritório", async () => {
	const service = build();
	await expect(
		service.uploadFile.execute(ctx, { ...input("a.pdf", PDF), clientId: null }),
	).rejects.toMatchObject({ code: "invalid_input" });
	await expect(
		service.uploadFile.execute(ctx, {
			...input("a.pdf", PDF),
			clientId: crypto.randomUUID(),
		}),
	).rejects.toMatchObject({ code: "not_found" });
});

test("se o banco falha, o arquivo enviado não fica órfão", async () => {
	const db = database.forModule("documents");
	const service = build({
		db: {
			...db,
			run: async () => {
				throw new Error("banco fora");
			},
		},
	});
	await expect(
		service.uploadFile.execute(ctx, input("a.pdf", PDF)),
	).rejects.toThrow("banco fora");
	expect(await stored()).toHaveLength(0);
});

test("queda entre o envio e a gravação: a limpeza apaga os bytes e o registro pendente", async () => {
	const db = database.forModule("documents");
	let now = new Date();
	let runs = 0;
	const local = createLocalStorage(directory);
	const service = build({
		now: () => now,
		// O processo morre depois de enviar: nem a gravação final nem a limpeza imediata acontecem.
		storage: {
			...local,
			delete: async () => {
				throw new Error("processo morto");
			},
		},
		db: {
			...db,
			run: async (context, work) => {
				runs += 1;
				if (runs > 1) throw new Error("processo morto");
				return db.run(context, work);
			},
		},
	});
	await expect(
		service.uploadFile.execute(ctx, input("a.pdf", PDF)),
	).rejects.toThrow("processo morto");
	expect(await stored()).toHaveLength(1);
	const healthy = build({ now: () => now });
	expect(
		(await healthy.listFiles.execute(ctx, { page: 1, pageSize: 10 })).total,
	).toBe(0);
	const [pending] = await purgeState();
	expect(pending).toBeDefined();
	const notFound = { code: "not_found" };
	const id = String(pending?.id);
	await expect(healthy.downloadFile.execute(ctx, id)).rejects.toMatchObject(
		notFound,
	);
	await expect(healthy.deleteFile.execute(ctx, id)).rejects.toMatchObject(
		notFound,
	);

	const system = systemContext(ctx.tenantId, "purge-deleted-files");
	const kept = await healthy.uploadFile.execute(ctx, input("b.pdf", PDF));
	await healthy.purgeDeletedFiles.execute(system);
	expect(await stored()).toHaveLength(2);
	now = new Date(now.getTime() + 2 * DAY);
	await healthy.purgeDeletedFiles.execute(system);
	expect(await stored()).toHaveLength(1);
	expect(await purgeState()).toEqual([{ id: kept.id, purged: false }]);
});

test("busca de arquivo por nome ignora acento, e a lista traz caso e cliente", async () => {
	const service = build();
	const legalCase = office.addCase([clientId]);
	await service.uploadFile.execute(ctx, {
		...input("Procuração Maria.pdf", PDF),
		caseId: legalCase.id,
	});
	await service.uploadFile.execute(ctx, input("contrato.pdf", PDF));
	const page = { page: 1, pageSize: 10 };
	const found = await service.listFiles.execute(ctx, {
		...page,
		query: "maria procuracao",
	});
	expect(found).toMatchObject({
		total: 1,
		items: [
			{
				name: "Procuração Maria.pdf",
				caseTitle: "Ação de cobrança",
				clientName: "Maria Exemplo",
			},
		],
	});
	const all = await service.listFiles.execute(ctx, page);
	expect(all.items.map(({ caseTitle }) => caseTitle)).toEqual([
		null,
		"Ação de cobrança",
	]);
});

test("armazenamento local não sai da pasta nem com chave adulterada", async () => {
	const outside = join(directory, "..", `fora-${crypto.randomUUID()}`);
	await writeFile(outside, "segredo");
	const root = join(directory, "raiz");
	const storage = createLocalStorage(root);
	const tenant = crypto.randomUUID();
	for (const key of [
		`../${outside.split("/").at(-1)}`,
		`${tenant}/../../x`,
		"/etc/passwd",
		`${tenant}/${crypto.randomUUID()}/x`,
		"",
	]) {
		await expect(storage.get(key)).rejects.toThrow(/inválida/);
		await expect(storage.delete(key)).rejects.toThrow(/inválida/);
	}
	expect(() => newObjectKey("../fora")).toThrow(/inválida/);
	expect(await readFile(outside, "utf8")).toBe("segredo");
	await rm(outside);
});

test("nome de arquivo perde caminho, controle e inversão de leitura", () => {
	expect(safeFileName("C:\\Users\\x\\contrato final.pdf")).toBe(
		"contrato final.pdf",
	);
	expect(safeFileName("a\u202egpj.exe\r\nX: y.pdf")).toBe("a gpj.exe X: y.pdf");
	expect(safeFileName(`${"a".repeat(500)}.pdf`)).toHaveLength(184);
	expect(safeFileName(".pdf")).toBe("arquivo.pdf");
});

test("S3: envia com chave do escritório, tenta de novo e devolve o mesmo conteúdo", async () => {
	const objects = new Map<string, Buffer>();
	const sent: string[] = [];
	let failures = 1;
	const send = async (command: unknown) => {
		if (command instanceof PutObjectCommand) {
			const { Bucket, Key, Body, ContentLength } = command.input;
			sent.push("put");
			if (failures-- > 0) throw new Error("rede caiu");
			if (!(Body instanceof Readable)) throw new Error("esperava fluxo");
			const data = await buffer(Body);
			expect([Bucket, ContentLength]).toEqual(["balde", data.length]);
			objects.set(Key ?? "", data);
			return {};
		}
		if (command instanceof GetObjectCommand) {
			const data = objects.get(command.input.Key ?? "");
			if (!data) throw new Error("NoSuchKey");
			return { Body: Readable.from([data]) };
		}
		if (command instanceof DeleteObjectCommand) {
			objects.delete(command.input.Key ?? "");
			return {};
		}
		if (command instanceof HeadBucketCommand) return {};
		throw new Error("comando inesperado");
	};
	// O tipo de `send` tem uma sobrecarga por comando; o falso atende só os quatro que usamos.
	const storage = createS3Storage({ send } as unknown as S3Sender, "balde");
	const service = build({ storage });
	const file = await service.uploadFile.execute(ctx, input("a.pdf", PDF));
	expect(sent).toHaveLength(2);
	expect([...objects.keys()][0]).toMatch(
		new RegExp(`^${ctx.tenantId}/[0-9a-f-]{36}$`),
	);
	const { content } = await service.downloadFile.execute(ctx, file.id);
	expect(await buffer(content)).toEqual(PDF);
	await storage.check();
	const [key] = objects.keys();
	await storage.delete(key ?? "");
	await expect(
		service.downloadFile.execute(ctx, file.id),
	).rejects.toMatchObject({
		code: "external_unavailable",
	});
});

const moduleApp = (env: Record<string, string>) => {
	const instance = documentsModule.create({
		db: database.forModule("documents"),
		deps: office.deps,
		env: documentsModule.env.parse(env),
		jobs: recordingJobQueue(),
		logger: silentLogger,
	});
	return {
		instance,
		app: createModuleTestApp(instance.routes.documents, () => ctx),
	};
};

test("rotas: envio em formulário e download que nunca abre no navegador", async () => {
	const { instance, app: starting } = moduleApp({
		DOCUMENTS_STORAGE_DIR: directory,
	});
	const app = await starting;
	const form = new FormData();
	form.append("file", new Blob([PDF]), "Procuração.pdf");
	const encoded = new Response(form);
	const uploaded = await app.inject({
		method: "POST",
		url: `/files?clientId=${clientId}`,
		headers: { "content-type": encoded.headers.get("content-type") ?? "" },
		payload: Buffer.from(await encoded.arrayBuffer()),
	});
	expect(uploaded.statusCode, uploaded.body).toBe(201);
	const downloaded = await app.inject(`/files/${uploaded.json().id}/download`);
	expect(downloaded.rawPayload).toEqual(PDF);
	expect(downloaded.headers).toMatchObject({
		"content-type": "application/pdf",
		"content-length": String(PDF.length),
		"content-disposition": `attachment; filename="Procuracao.pdf"; filename*=UTF-8''Procura%C3%A7%C3%A3o.pdf`,
		"x-content-type-options": "nosniff",
	});
	const wrong = await app.inject({
		method: "POST",
		url: `/files?clientId=${clientId}`,
		payload: { file: "x" },
	});
	expect(wrong.statusCode).toBe(400);
	expect(await instance.health?.()).toEqual({ status: "ok" });
	expect(instance.jobs).toMatchObject([
		{ name: "purge-deleted-files", cron: expect.any(String) },
	]);
	await app.close();
});

test("sem armazenamento configurado, avisa em vez de perder o arquivo", async () => {
	const { instance, app: starting } = moduleApp({});
	await (await starting).close();
	expect(await instance.health?.()).toMatchObject({ status: "degraded" });
	const service = createFileUseCases({
		db: database.forModule("documents"),
		contracts: office.deps,
		logger: silentLogger,
		storage: null,
	});
	await expect(
		service.uploadFile.execute(ctx, input("a.pdf", PDF)),
	).rejects.toMatchObject({
		code: "external_unavailable",
	});
	expect(
		documentsModule.env.safeParse({ DOCUMENTS_S3_BUCKET: "balde" }).success,
	).toBe(false);
});

test("rotas: arquivo acima do limite é recusado e envio interrompido não deixa sobra", async () => {
	const files = build({ maxFileBytes: 100_000 });
	const db = database.forModule("documents");
	const templates = createTemplateUseCases({ db });
	const documents = createDocumentUseCases({
		db,
		contracts: office.deps,
		getTemplate: templates.getDocumentTemplate,
		logger: silentLogger,
	});
	const app = await createModuleTestApp(
		documentsRoutes({ documents, templates, files }),
		() => ctx,
	);
	const address = await app.listen({ port: 0, host: "127.0.0.1" });
	const url = `${address}/files?clientId=${clientId}`;
	const post = (data: Buffer) => {
		const body = new FormData();
		body.append("file", new Blob([new Uint8Array(data)]), "a.pdf");
		return fetch(url, { method: "POST", body });
	};
	for (const extra of [100_000, 150_000]) {
		const response = await post(Buffer.concat([PDF, Buffer.alloc(extra)]));
		expect(response.status).toBe(400);
		expect(await response.json()).toMatchObject({
			message: expect.stringContaining("limite"),
		});
	}

	const interrupted = request(url, {
		method: "POST",
		headers: {
			"content-type": "multipart/form-data; boundary=x",
			"content-length": 5_000,
		},
	});
	const closed = new Promise((resolve) => interrupted.on("error", resolve));
	interrupted.write(
		'--x\r\ncontent-disposition: form-data; name="file"; filename="a.pdf"\r\n\r\n%PDF-1.7',
	);
	await sleep(50);
	interrupted.destroy();
	await closed;

	expect((await post(PDF)).status).toBe(201);
	expect(await stored()).toHaveLength(1);
	expect(
		(await files.listFiles.execute(ctx, { page: 1, pageSize: 10 })).total,
	).toBe(1);
	await app.close();
});
