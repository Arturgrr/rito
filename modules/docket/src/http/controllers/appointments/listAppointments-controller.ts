import { appointmentStatus } from "@rito/contracts";
import {
	civilDate,
	ctxOf,
	errorResponses,
	pageOf,
	pageQuery,
} from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { ListAppointmentsUseCase } from "../../../usecases/appointments/listAppointments-usecase.ts";
import { appointment } from "../../schemas/appointment-schemas.ts";

export function listAppointmentsController(
	useCase: ListAppointmentsUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.get(
			"/appointments",
			{
				schema: {
					operationId: "listAppointments",
					summary: "Compromissos de um período",
					description:
						"`from` e `to` são dias no fuso de São Paulo, os dois incluídos. Cancelados só aparecem com `status=cancelled`.",
					querystring: pageQuery.extend({
						from: civilDate,
						to: civilDate,
						status: appointmentStatus.optional(),
						caseId: z.uuid().optional(),
					}),
					response: { 200: pageOf(appointment), ...errorResponses },
				},
			},
			(request) => useCase.execute(ctxOf(request), request.query),
		);
	};
}
