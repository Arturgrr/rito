import { ctxOf, errorResponses, idParams } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { DownloadDocumentDocxUseCase } from "../../../usecases/documents/downloadDocumentDocx-usecase.ts";
import { sendAsAttachment } from "../../attachment.ts";
import { versionQuery } from "../../schemas/document-schemas.ts";
import { binary } from "../../schemas/file-schemas.ts";

const DOCX =
	"application/vnd.openxmlformats-officedocument.wordprocessingml.document";

export function downloadDocumentDocxController(
	useCase: DownloadDocumentDocxUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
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
				const { fileName, data } = await useCase.execute(
					ctxOf(request),
					request.params.id,
					request.query.version,
				);
				sendAsAttachment(reply, fileName, DOCX, data.length);
				return reply.send(data);
			},
		);
	};
}
