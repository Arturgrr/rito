import { ctxOf, errorResponses } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { GetDeadlineBoardUseCase } from "../../../usecases/deadlines/getDeadlineBoard-usecase.ts";
import { board } from "../../schemas/deadline-schemas.ts";

export function getDeadlineBoardController(
	useCase: GetDeadlineBoardUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.get(
			"/board",
			{
				schema: {
					operationId: "getDeadlineBoard",
					summary:
						"Prazos vencidos, de hoje, dos próximos 7 dias, a confirmar e publicações para ler",
					response: { 200: board, ...errorResponses },
				},
			},
			(request) => useCase.execute(ctxOf(request)),
		);
	};
}
