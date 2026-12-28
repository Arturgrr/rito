import { AppError, ctxOf, errorResponses } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { fileTooLarge } from "../../../usecases/files/spool-upload.ts";
import type { UploadFileUseCase } from "../../../usecases/files/uploadFile-usecase.ts";
import { fileView } from "../../schemas/file-schemas.ts";

const MULTIPART_OVERHEAD = 64 * 1024;

export function uploadFileController(
	useCase: UploadFileUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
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
					// O conteúdo é lido em fluxo no usecase; aqui só documenta.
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
				if (!(size <= useCase.maxFileBytes + MULTIPART_OVERHEAD)) {
					reply.header("connection", "close");
					throw fileTooLarge(useCase.maxFileBytes);
				}
				try {
					const part = await request.file();
					if (!part) throw new AppError("invalid_input", "Escolha um arquivo.");
					const created = await useCase.execute(ctx, {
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
	};
}
