import { ctxOf, errorResponses, idParams } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { CompleteAppointmentUseCase } from "../../../usecases/appointments/completeAppointment-usecase.ts";
import { appointmentDetail } from "../../schemas/appointment-schemas.ts";

export function completeAppointmentController(
	useCase: CompleteAppointmentUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.post(
			"/appointments/:id/complete",
			{
				schema: {
					operationId: "completeAppointment",
					summary: "Marca o compromisso como realizado",
					params: idParams,
					response: { 200: appointmentDetail, ...errorResponses },
				},
			},
			(request) => useCase.execute(ctxOf(request), request.params.id),
		);
	};
}
