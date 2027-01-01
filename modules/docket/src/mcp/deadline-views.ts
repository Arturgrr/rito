import type { Computation } from "../usecases/deadlines/deadline-calculation.ts";
import type { DeadlineView } from "../usecases/deadlines/deadline-views.ts";
import { describeDays } from "../usecases/deadlines/text.ts";

/** Prazo enxuto para o agente. */
export function briefDeadline(view: DeadlineView) {
	return {
		id: view.id,
		title: view.title.slice(0, 200),
		status: view.status,
		needsHumanConfirmation: view.status === "proposed",
		dueOn: view.dueOn,
		earliestOn: view.earliestOn,
		needsReading: view.needsReading,
		overdue: view.overdue,
		caseId: view.caseId,
		caseTitle: view.caseTitle,
		cnjNumber: view.cnjNumber,
		courtCode: view.courtCode,
		warnings: view.warnings.slice(0, 3).map((text) => text.slice(0, 300)),
		moreWarnings: Math.max(0, view.warnings.length - 3),
	};
}

/** Conta enxuta para o agente: fim de semana não precisa de explicação. */
export function briefComputation(result: Computation) {
	return {
		publishedOn: result.publishedOn,
		startsOn: result.startsOn,
		dueOn: result.dueOn,
		officialCalendar: result.officialCalendar,
		skipped: describeDays(
			result.skipped
				.filter(({ reason }) => reason !== "sábado" && reason !== "domingo")
				.map(({ date, reason }) => ({ date, name: reason })),
		).slice(0, 2000),
	};
}
