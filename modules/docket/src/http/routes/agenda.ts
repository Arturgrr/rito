import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { AppointmentUseCases } from "../../usecases/appointments/index.ts";
import { cancelAppointmentController } from "../controllers/appointments/cancelAppointment-controller.ts";
import { completeAppointmentController } from "../controllers/appointments/completeAppointment-controller.ts";
import { confirmAppointmentController } from "../controllers/appointments/confirmAppointment-controller.ts";
import { createAppointmentController } from "../controllers/appointments/createAppointment-controller.ts";
import { discardAppointmentController } from "../controllers/appointments/discardAppointment-controller.ts";
import { getAppointmentController } from "../controllers/appointments/getAppointment-controller.ts";
import { listAppointmentsController } from "../controllers/appointments/listAppointments-controller.ts";
import { rescheduleAppointmentController } from "../controllers/appointments/rescheduleAppointment-controller.ts";
import { updateAppointmentController } from "../controllers/appointments/updateAppointment-controller.ts";

export function agendaRoutes(
	useCases: AppointmentUseCases,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.register(listAppointmentsController(useCases.listAppointments));
		app.register(createAppointmentController(useCases.createAppointment));
		app.register(getAppointmentController(useCases.getAppointment));
		app.register(updateAppointmentController(useCases.updateAppointment));
		app.register(
			rescheduleAppointmentController(useCases.rescheduleAppointment),
		);
		app.register(confirmAppointmentController(useCases.confirmAppointment));
		app.register(discardAppointmentController(useCases.discardAppointment));
		app.register(cancelAppointmentController(useCases.cancelAppointment));
		app.register(completeAppointmentController(useCases.completeAppointment));
	};
}
