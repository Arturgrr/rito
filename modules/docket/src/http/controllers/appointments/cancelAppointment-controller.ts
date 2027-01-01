import { ctxOf, errorResponses, idParams } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { CancelAppointmentUseCase } from "../../../usecases/appointments/cancelAppointment-usecase.ts";
import {
	appointmentDetail,
	reasonBody,
} from "../../schemas/appointment-schemas.ts";

export function cancelAppointmentController(
	useCase: CancelAppointmentUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.post(
			"/appointments/:id/cancel",
			{
				schema: {
					operationId: "cancelAppointment",
					summary: "Cancela um compromisso agendado",
					params: idParams,
					body: reasonBody,
					response: { 200: appointmentDetail, ...errorResponses },
				},
			},
			(request) =>
				useCase.execute(ctxOf(request), request.params.id, request.body.reason),
		);
	};
}
