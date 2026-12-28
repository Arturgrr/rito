import { ctxOf, errorResponses, idParams } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { RescheduleAppointmentUseCase } from "../../../usecases/appointments/rescheduleAppointment-usecase.ts";
import {
	appointmentDetail,
	reasonBody,
	when,
} from "../../schemas/appointment-schemas.ts";

export function rescheduleAppointmentController(
	useCase: RescheduleAppointmentUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.post(
			"/appointments/:id/reschedule",
			{
				schema: {
					operationId: "rescheduleAppointment",
					summary: "Remarca o compromisso",
					params: idParams,
					body: reasonBody.extend({ when }),
					response: { 200: appointmentDetail, ...errorResponses },
				},
			},
			(request) =>
				useCase.execute(ctxOf(request), request.params.id, request.body),
		);
	};
}
