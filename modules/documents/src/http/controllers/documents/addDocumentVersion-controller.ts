import { ctxOf, errorResponses, idParams } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { AddDocumentVersionUseCase } from "../../../usecases/documents/addDocumentVersion-usecase.ts";
import {
	content,
	TEXT_BODY_LIMIT,
	versionView,
} from "../../schemas/document-schemas.ts";

export function addDocumentVersionController(
	useCase: AddDocumentVersionUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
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
						await useCase.execute(
							ctxOf(request),
							request.params.id,
							request.body,
						),
					),
		);
	};
}
