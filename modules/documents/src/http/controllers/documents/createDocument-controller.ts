import { ctxOf, errorResponses } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { CreateDocumentUseCase } from "../../../usecases/documents/createDocument-usecase.ts";
import {
	createDocumentBody,
	TEXT_BODY_LIMIT,
} from "../../schemas/document-schemas.ts";

export function createDocumentController(
	useCase: CreateDocumentUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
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
					.send(await useCase.execute(ctxOf(request), request.body)),
		);
	};
}
