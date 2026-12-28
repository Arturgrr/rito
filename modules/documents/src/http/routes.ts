import multipart from "@fastify/multipart";
import { documentStatus } from "@rito/contracts";
import {
	AppError,
	ctxOf,
	errorResponses,
	idParams,
	pageOf,
	pageQuery,
	plausibleDate,
} from "@rito/module-kit";
import type { FastifyReply } from "fastify";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { DocumentService } from "../core/document-service.ts";
import { FIELD_LABELS } from "../core/fields.ts";
import { type FileService, safeFileName } from "../core/file-service.ts";
import type { TemplateService } from "../core/template-service.ts";
import {
	binary,
	content,
	createDocumentBody,
	documentKind,
	documentListItem,
	documentWithContent,
	fieldView,
	fileListItem,
	fileView,
	previewView,
	templateBody,
	templateView,
	textPreviewBody,
	textPreviewView,
	updateDocumentBody,
	versionView,
} from "./schemas.ts";

/** O limite do servidor é 1 MiB; uma peça longa em UTF-8 com escapes de JSON passa disso. */
const TEXT_BODY_LIMIT = 2 * 1024 * 1024;
const MULTIPART_OVERHEAD = 64 * 1024;
const DOCX =
	"application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const versionNumber = z.coerce.number().int().min(1);
const versionQuery = z.object({ version: versionNumber.optional() });
const noContent = { 204: z.null(), ...errorResponses };

export function documentsRoutes(service: {
	documents: DocumentService;
	templates: TemplateService;
	files: FileService;
}): FastifyPluginAsyncZod {
	const { documents, templates, files } = service;
	return async (app) => {
		await app.register(multipart, {
			limits: {
				// Um byte a mais: quem recusa, com mensagem própria, é o serviço.
				fileSize: files.maxFileBytes + 1,
				files: 1,
				fields: 5,
				parts: 6,
				headerPairs: 50,
			},
			throwFileSizeLimit: false,
		});

		app.get(
			"/",
			{
				schema: {
					operationId: "listDocuments",
					summary: "Documentos do escritório",
					querystring: pageQuery.extend({
						query: z.string().trim().min(1).max(100).optional(),
						status: documentStatus.optional(),
						caseId: z.uuid().optional(),
						clientId: z.uuid().optional(),
					}),
					response: { 200: pageOf(documentListItem), ...errorResponses },
				},
			},
			(request) => documents.list(ctxOf(request), request.query),
		);

		app.post(
			"/",
			{
				bodyLimit: TEXT_BODY_LIMIT,
				schema: {
					operationId: "createDocument",
					summary: "Cria um documento em rascunho, do zero ou de um modelo",
					body: createDocumentBody,
					response: { 201: z.object({ id: z.uuid() }), ...errorResponses },
				},
			},
			async (request, reply) =>
				reply
					.status(201)
					.send(await documents.create(ctxOf(request), request.body)),
		);

		app.get(
			"/:id",
			{
				schema: {
					operationId: "getDocument",
					summary: "Documento com o texto da versão atual",
					params: idParams,
					response: { 200: documentWithContent, ...errorResponses },
				},
			},
			(request) => documents.get(ctxOf(request), request.params.id),
		);

		app.patch(
			"/:id",
			{
				schema: {
					operationId: "updateDocument",
					summary: "Altera título, tipo e vínculos de um rascunho",
					params: idParams,
					body: updateDocumentBody,
					response: noContent,
				},
			},
			async (request, reply) => {
				await documents.updateDetails(
					ctxOf(request),
					request.params.id,
					request.body,
				);
				return reply.status(204).send(null);
			},
		);

		app.delete(
			"/:id",
			{
				schema: {
					operationId: "deleteDocument",
					summary: "Exclui um rascunho",
					params: idParams,
					response: noContent,
				},
			},
			async (request, reply) => {
				await documents.remove(ctxOf(request), request.params.id);
				return reply.status(204).send(null);
			},
		);

		app.get(
			"/:id/versions",
			{
				schema: {
					operationId: "listDocumentVersions",
					summary: "Versões do documento e quem escreveu cada uma",
					params: idParams,
					response: { 200: z.array(versionView), ...errorResponses },
				},
			},
			(request) => documents.listVersions(ctxOf(request), request.params.id),
		);

		app.get(
			"/:id/versions/:number",
			{
				schema: {
					operationId: "getDocumentVersion",
					summary: "Texto de uma versão",
					params: idParams.extend({ number: versionNumber }),
					response: { 200: documentWithContent, ...errorResponses },
				},
			},
			(request) =>
				documents.get(ctxOf(request), request.params.id, request.params.number),
		);

		app.post(
			"/:id/versions",
			{
				bodyLimit: TEXT_BODY_LIMIT,
				schema: {
					operationId: "addDocumentVersion",
					summary: "Salva uma nova versão do rascunho",
					params: idParams,
					body: z.object({
						baseVersion: z
							.number()
							.int()
							.min(1)
							.describe(
								"Versão aberta na tela. Se já houver outra, dá conflito.",
							),
						content,
						note: z.string().trim().max(500).optional(),
					}),
					response: { 201: versionView, ...errorResponses },
				},
			},
			async (request, reply) =>
				reply
					.status(201)
					.send(
						await documents.addVersion(
							ctxOf(request),
							request.params.id,
							request.body,
						),
					),
		);

		app.post(
			"/:id/approval",
			{
				schema: {
					operationId: "approveDocument",
					summary: "Aprova uma versão e congela o texto e os dados",
					params: idParams,
					body: z.object({ version: z.number().int().min(1) }),
					response: noContent,
				},
			},
			async (request, reply) => {
				await documents.approve(
					ctxOf(request),
					request.params.id,
					request.body.version,
				);
				return reply.status(204).send(null);
			},
		);

		app.delete(
			"/:id/approval",
			{
				schema: {
					operationId: "reopenDocument",
					summary: "Desfaz a aprovação e volta a rascunho",
					params: idParams,
					response: noContent,
				},
			},
			async (request, reply) => {
				await documents.reopen(ctxOf(request), request.params.id);
				return reply.status(204).send(null);
			},
		);

		app.put(
			"/:id/filing",
			{
				schema: {
					operationId: "recordDocumentFiling",
					summary: "Registra, ou corrige, o protocolo feito fora do Rito",
					params: idParams,
					body: z.object({
						filedOn: plausibleDate,
						protocolNumber: z.string().trim().min(1).max(100),
					}),
					response: noContent,
				},
			},
			async (request, reply) => {
				await documents.recordFiling(
					ctxOf(request),
					request.params.id,
					request.body,
				);
				return reply.status(204).send(null);
			},
		);

		app.get(
			"/:id/preview",
			{
				schema: {
					operationId: "previewDocument",
					summary:
						"Documento preenchido, em HTML seguro, e os campos que faltam",
					params: idParams,
					querystring: versionQuery,
					response: { 200: previewView, ...errorResponses },
				},
			},
			(request) =>
				documents.preview(
					ctxOf(request),
					request.params.id,
					request.query.version,
				),
		);

		app.get(
			"/:id/docx",
			{
				schema: {
					operationId: "downloadDocumentDocx",
					summary: "Baixa o documento em .docx",
					params: idParams,
					querystring: versionQuery,
					response: { 200: binary, ...errorResponses },
				},
			},
			async (request, reply) => {
				const { fileName, data } = await documents.exportDocx(
					ctxOf(request),
					request.params.id,
					request.query.version,
				);
				sendAsAttachment(reply, fileName, DOCX, data.length);
				return reply.send(data);
			},
		);

		app.post(
			"/preview",
			{
				bodyLimit: TEXT_BODY_LIMIT,
				schema: {
					operationId: "previewDocumentText",
					summary: "Prévia de um texto que ainda não foi salvo",
					body: textPreviewBody,
					response: { 200: textPreviewView, ...errorResponses },
				},
			},
			(request) => documents.previewText(ctxOf(request), request.body),
		);

		app.get(
			"/fields",
			{
				schema: {
					operationId: "listDocumentFields",
					summary: "Campos que um modelo ou documento pode usar",
					response: { 200: z.array(fieldView), ...errorResponses },
				},
			},
			async () =>
				fieldView.shape.field.options.map((field) => ({
					field,
					label: FIELD_LABELS[field],
				})),
		);

		app.get(
			"/templates",
			{
				schema: {
					operationId: "listDocumentTemplates",
					summary: "Modelos do escritório",
					response: {
						200: z.array(
							z.object({
								id: z.uuid(),
								name: z.string(),
								kind: documentKind,
							}),
						),
						...errorResponses,
					},
				},
			},
			(request) => templates.list(ctxOf(request)),
		);

		app.post(
			"/templates",
			{
				bodyLimit: TEXT_BODY_LIMIT,
				schema: {
					operationId: "createDocumentTemplate",
					summary: "Cria um modelo",
					body: templateBody,
					response: { 201: templateView, ...errorResponses },
				},
			},
			async (request, reply) =>
				reply
					.status(201)
					.send(await templates.create(ctxOf(request), request.body)),
		);

		app.get(
			"/templates/:id",
			{
				schema: {
					operationId: "getDocumentTemplate",
					summary: "Modelo com o texto",
					params: idParams,
					response: { 200: templateView, ...errorResponses },
				},
			},
			(request) => templates.get(ctxOf(request), request.params.id),
		);

		app.put(
			"/templates/:id",
			{
				bodyLimit: TEXT_BODY_LIMIT,
				schema: {
					operationId: "updateDocumentTemplate",
					summary: "Altera um modelo",
					params: idParams,
					body: templateBody.extend({ revision: z.number().int().min(1) }),
					response: { 200: templateView, ...errorResponses },
				},
			},
			(request) =>
				templates.update(ctxOf(request), request.params.id, request.body),
		);

		app.delete(
			"/templates/:id",
			{
				schema: {
					operationId: "archiveDocumentTemplate",
					summary: "Arquiva um modelo",
					params: idParams,
					response: noContent,
				},
			},
			async (request, reply) => {
				await templates.archive(ctxOf(request), request.params.id);
				return reply.status(204).send(null);
			},
		);

		app.get(
			"/files",
			{
				schema: {
					operationId: "listFiles",
					summary: "Arquivos anexados a casos e clientes",
					querystring: pageQuery.extend({
						query: z.string().trim().min(1).max(100).optional(),
						caseId: z.uuid().optional(),
						clientId: z.uuid().optional(),
					}),
					response: { 200: pageOf(fileListItem), ...errorResponses },
				},
			},
			(request) => files.list(ctxOf(request), request.query),
		);

		app.post(
			"/files",
			{
				config: { rateLimit: { max: 60, timeWindow: "1 minute" } },
				schema: {
					operationId: "uploadFile",
					summary: "Anexa um arquivo a um caso ou cliente",
					consumes: ["multipart/form-data"],
					querystring: z.object({
						caseId: z.uuid().optional(),
						clientId: z.uuid().optional(),
					}),
					// O conteúdo é lido em fluxo no serviço; aqui só documenta.
					body: z.unknown().meta({
						type: "object",
						properties: { file: { type: "string", format: "binary" } },
						required: ["file"],
					}),
					response: { 201: fileView, ...errorResponses },
				},
			},
			async (request, reply) => {
				const ctx = ctxOf(request);
				if (!request.isMultipart()) {
					throw new AppError("invalid_input", "Envie o arquivo em formulário.");
				}
				// O Fastify não aplica `bodyLimit` a formulário. Sem tamanho declarado, também recusa.
				const size = Number(request.headers["content-length"]);
				if (!(size <= files.maxFileBytes + MULTIPART_OVERHEAD)) {
					reply.header("connection", "close");
					throw files.tooLarge();
				}
				try {
					const part = await request.file();
					if (!part) throw new AppError("invalid_input", "Escolha um arquivo.");
					const created = await files.upload(ctx, {
						caseId: request.query.caseId ?? null,
						clientId: request.query.clientId ?? null,
						name: part.filename,
						source: part.file,
					});
					return reply.status(201).send(created);
				} catch (error) {
					// Descarta o resto do envio; senão a conexão fica presa e o navegador não vê o motivo.
					request.raw.resume();
					throw error;
				}
			},
		);

		app.get(
			"/files/:id/download",
			{
				schema: {
					operationId: "downloadFile",
					summary: "Baixa um arquivo",
					params: idParams,
					response: { 200: binary, ...errorResponses },
				},
			},
			async (request, reply) => {
				const { file, content: stream } = await files.download(
					ctxOf(request),
					request.params.id,
				);
				sendAsAttachment(reply, file.name, file.mediaType, file.sizeBytes);
				return reply.send(stream);
			},
		);

		app.delete(
			"/files/:id",
			{
				schema: {
					operationId: "deleteFile",
					summary: "Exclui um arquivo",
					params: idParams,
					response: noContent,
				},
			},
			async (request, reply) => {
				await files.remove(ctxOf(request), request.params.id);
				return reply.status(204).send(null);
			},
		);
	};
}

/** Sempre baixa, nunca abre dentro do Rito: arquivo de terceiro não roda na origem do sistema. */
function sendAsAttachment(
	reply: FastifyReply,
	fileName: string,
	mediaType: string,
	size: number,
) {
	const name = safeFileName(fileName);
	const ascii = name
		.normalize("NFD")
		.replace(/[^\x20-\x7e]/g, "")
		.replace(/["\\%]/g, "_");
	const encoded = encodeURIComponent(name).replace(
		/['()*]/g,
		(char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
	);
	reply
		.header("content-type", mediaType)
		.header("content-length", size)
		.header(
			"content-disposition",
			`attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`,
		)
		.header("x-content-type-options", "nosniff")
		.header("content-security-policy", "default-src 'none'; sandbox")
		.header("cache-control", "private, no-store");
}
