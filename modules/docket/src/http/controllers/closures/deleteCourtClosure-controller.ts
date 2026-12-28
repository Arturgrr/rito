import { ctxOf, errorResponses, idParams } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { DeleteCourtClosureUseCase } from "../../../usecases/closures/deleteCourtClosure-usecase.ts";

export function deleteCourtClosureController(
	useCase: DeleteCourtClosureUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.delete(
			"/closures/:id",
			{
				schema: {
					operationId: "deleteCourtClosure",
					summary: "Apaga um feriado e aponta os prazos que dependiam dele",
					params: idParams,
					response: {
						200: z.object({ affectedDeadlineIds: z.array(z.uuid()) }),
						...errorResponses,
					},
				},
			},
			(request) => useCase.execute(ctxOf(request), request.params.id),
		);
	};
}
