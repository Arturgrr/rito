import { ctxOf, errorResponses, idParams } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { appointmentFields } from "../../../usecases/appointments/appointment-fields.ts";
import type { UpdateAppointmentUseCase } from "../../../usecases/appointments/updateAppointment-usecase.ts";
import { appointmentDetail } from "../../schemas/appointment-schemas.ts";

export function updateAppointmentController(
	useCase: UpdateAppointmentUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.patch(
			"/appointments/:id",
			{
				schema: {
					operationId: "updateAppointment",
					summary: "Altera os dados, menos o horário",
					params: idParams,
					body: z
						.object(appointmentFields)
						.partial()
						.refine((data) => Object.keys(data).length > 0, {
							message: "Informe o que mudar.",
						}),
					response: { 200: appointmentDetail, ...errorResponses },
				},
			},
			(request) =>
				useCase.execute(ctxOf(request), request.params.id, request.body),
		);
	};
}
