import { errorResponses } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { ListCourtCalendarsUseCase } from "../../../usecases/closures/listCourtCalendars-usecase.ts";
import { calendarCoverage } from "../../schemas/closure-schemas.ts";

export function listCourtCalendarsController(
	useCase: ListCourtCalendarsUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.get(
			"/calendars",
			{
				schema: {
					operationId: "listCourtCalendars",
					summary: "Calendários oficiais dos tribunais e os que faltam",
					response: { 200: z.array(calendarCoverage), ...errorResponses },
				},
			},
			async () => useCase.execute(),
		);
	};
}
