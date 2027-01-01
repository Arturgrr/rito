import { ctxOf, errorResponses, idParams } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { DownloadFileUseCase } from "../../../usecases/files/downloadFile-usecase.ts";
import { sendAsAttachment } from "../../attachment.ts";
import { binary } from "../../schemas/file-schemas.ts";

export function downloadFileController(
	useCase: DownloadFileUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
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
				const { file, content: stream } = await useCase.execute(
					ctxOf(request),
					request.params.id,
				);
				sendAsAttachment(reply, file.name, file.mediaType, file.sizeBytes);
				return reply.send(stream);
			},
		);
	};
}
