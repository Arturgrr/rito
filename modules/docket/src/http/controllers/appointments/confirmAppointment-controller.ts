import { ctxOf, errorResponses, idParams } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { ConfirmAppointmentUseCase } from "../../../usecases/appointments/confirmAppointment-usecase.ts";
import { appointmentDetail } from "../../schemas/appointment-schemas.ts";

export function confirmAppointmentController(
	useCase: ConfirmAppointmentUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.post(
			"/appointments/:id/confirm",
			{
				schema: {
					operationId: "confirmAppointment",
					summary: "Confirma uma proposta e põe na agenda",
					params: idParams,
					response: { 200: appointmentDetail, ...errorResponses },
				},
			},
			(request) => useCase.execute(ctxOf(request), request.params.id),
		);
	};
}
