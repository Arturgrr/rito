import type { AgendaApi, DeadlinesApi } from "@rito/contracts";
import type { AlertDeps } from "../alerts/react-to-event.ts";
import { RemindAppointmentsUseCase } from "./remindAppointments-usecase.ts";
import { RemindDeadlinesUseCase } from "./remindDeadlines-usecase.ts";

export function createReminderUseCases(
	deps: AlertDeps & { deadlines: DeadlinesApi; agenda: AgendaApi },
) {
	return {
		remindAppointments: new RemindAppointmentsUseCase(deps),
		remindDeadlines: new RemindDeadlinesUseCase(deps),
	};
}
