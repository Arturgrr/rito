import type { AgentTool } from "@rito/module-kit";
import type { AppointmentUseCases } from "../usecases/appointments/index.ts";
import { listAppointmentsTool } from "./tools/listAppointments-tool.ts";
import { proposeAppointmentTool } from "./tools/proposeAppointment-tool.ts";

export function agendaTools(useCases: AppointmentUseCases): AgentTool[] {
	return [
		listAppointmentsTool(useCases.listAppointmentsForAgent),
		proposeAppointmentTool(useCases.proposeAppointment),
	];
}
