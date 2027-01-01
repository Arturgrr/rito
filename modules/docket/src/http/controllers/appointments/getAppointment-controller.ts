import { ctxOf, errorResponses, idParams } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { GetAppointmentUseCase } from "../../../usecases/appointments/getAppointment-usecase.ts";
import { appointmentDetail } from "../../schemas/appointment-schemas.ts";

export function getAppointmentController(
	useCase: GetAppointmentUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.get(
			"/appointments/:id",
			{
				schema: {
					operationId: "getAppointment",
					summary: "Compromisso com histórico e choques de horário",
					params: idParams,
					response: { 200: appointmentDetail, ...errorResponses },
				},
			},
			(request) => useCase.execute(ctxOf(request), request.params.id),
		);
	};
}
