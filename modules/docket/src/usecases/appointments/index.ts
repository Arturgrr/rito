import type { AppointmentDeps } from "./appointment-detail.ts";
import { CancelAppointmentUseCase } from "./cancelAppointment-usecase.ts";
import { CompleteAppointmentUseCase } from "./completeAppointment-usecase.ts";
import { ConfirmAppointmentUseCase } from "./confirmAppointment-usecase.ts";
import { CreateAppointmentUseCase } from "./createAppointment-usecase.ts";
import { DiscardAppointmentUseCase } from "./discardAppointment-usecase.ts";
import { GetAppointmentUseCase } from "./getAppointment-usecase.ts";
import { ListAppointmentsUseCase } from "./listAppointments-usecase.ts";
import { ListAppointmentsBetweenUseCase } from "./listAppointmentsBetween-usecase.ts";
import { ListAppointmentsForAgentUseCase } from "./listAppointmentsForAgent-usecase.ts";
import { ProposeAppointmentUseCase } from "./proposeAppointment-usecase.ts";
import { RescheduleAppointmentUseCase } from "./rescheduleAppointment-usecase.ts";
import { UpdateAppointmentUseCase } from "./updateAppointment-usecase.ts";

export function createAppointmentUseCases(deps: AppointmentDeps) {
	const listAppointments = new ListAppointmentsUseCase(deps);
	return {
		cancelAppointment: new CancelAppointmentUseCase(deps),
		completeAppointment: new CompleteAppointmentUseCase(deps),
		confirmAppointment: new ConfirmAppointmentUseCase(deps),
		createAppointment: new CreateAppointmentUseCase(deps),
		discardAppointment: new DiscardAppointmentUseCase(deps),
		getAppointment: new GetAppointmentUseCase(deps),
		listAppointments,
		listAppointmentsBetween: new ListAppointmentsBetweenUseCase(deps),
		listAppointmentsForAgent: new ListAppointmentsForAgentUseCase({
			listAppointments,
		}),
		proposeAppointment: new ProposeAppointmentUseCase(deps),
		rescheduleAppointment: new RescheduleAppointmentUseCase(deps),
		updateAppointment: new UpdateAppointmentUseCase(deps),
	};
}

export type AppointmentUseCases = ReturnType<typeof createAppointmentUseCases>;
