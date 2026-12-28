import { ctxOf, errorResponses } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { PreviewDocumentTextUseCase } from "../../../usecases/documents/previewDocumentText-usecase.ts";
import {
	TEXT_BODY_LIMIT,
	textPreviewBody,
	textPreviewView,
} from "../../schemas/document-schemas.ts";

export function previewDocumentTextController(
	useCase: PreviewDocumentTextUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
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
			(request) => useCase.execute(ctxOf(request), request.body),
		);
	};
}
