import { ctxOf, errorResponses, idParams } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { DiscardAppointmentUseCase } from "../../../usecases/appointments/discardAppointment-usecase.ts";
import {
	appointmentDetail,
	reasonBody,
} from "../../schemas/appointment-schemas.ts";

export function discardAppointmentController(
	useCase: DiscardAppointmentUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.post(
			"/appointments/:id/discard",
			{
				schema: {
					operationId: "discardAppointment",
					summary: "Descarta uma proposta",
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
