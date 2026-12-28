import { ctxOf, errorResponses, idParams } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { AddCaseNoteUseCase } from "../../../usecases/notes/addCaseNote-usecase.ts";
import { noteView } from "../../schemas/case-schemas.ts";

export function addCaseNoteController(
	useCase: AddCaseNoteUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.post(
			"/:id/notes",
			{
				schema: {
					operationId: "addCaseNote",
					summary: "Anota no caso. Anotação não é alterada nem apagada",
					params: idParams,
					body: z.object({ body: z.string().trim().min(1).max(10_000) }),
					response: { 201: noteView, ...errorResponses },
				},
			},
			async (request, reply) =>
				reply
					.status(201)
					.send(
						await useCase.execute(
							ctxOf(request),
							request.params.id,
							request.body.body,
						),
					),
		);
	};
}
