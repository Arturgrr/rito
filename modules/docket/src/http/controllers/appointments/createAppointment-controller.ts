import { ctxOf, errorResponses } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { appointmentDetails } from "../../../usecases/appointments/appointment-fields.ts";
import type { CreateAppointmentUseCase } from "../../../usecases/appointments/createAppointment-usecase.ts";
import { appointmentDetail, when } from "../../schemas/appointment-schemas.ts";

export function createAppointmentController(
	useCase: CreateAppointmentUseCase,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.post(
			"/appointments",
			{
				schema: {
					operationId: "createAppointment",
					summary: "Agenda um compromisso",
					body: appointmentDetails.extend({ when }),
					response: { 201: appointmentDetail, ...errorResponses },
				},
			},
			async (request, reply) =>
				reply
					.status(201)
					.send(await useCase.execute(ctxOf(request), request.body)),
		);
	};
}
