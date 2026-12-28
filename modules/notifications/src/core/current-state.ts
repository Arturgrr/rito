import type {
	AgendaApi,
	AppointmentSummary,
	DeadlineSummary,
	DeadlinesApi,
} from "@rito/contracts";
import type { CivilDate, RequestContext } from "@rito/module-kit";

/**
 * Vale o que os módulos de prazo e agenda dizem agora, não o que um evento antigo dizia: o prazo pode ter
 * sido cumprido e a audiência, remarcada, depois que o aviso entrou na fila.
 */
export interface Subject {
	type: string;
	id: string;
	state: string | null;
}

export const startOf = (appointment: Pick<AppointmentSummary, "startsAt">) =>
	new Date(appointment.startsAt).toISOString();

export const isUpcoming = ({ status }: Pick<AppointmentSummary, "status">) =>
	status === "scheduled" || status === "proposed";

const MINUTE = 60_000;

export function appointmentsAround(
	agenda: AgendaApi,
	ctx: RequestContext,
	starts: readonly string[],
): Promise<AppointmentSummary[]> {
	const times = starts.map((start) => Date.parse(start));
	return agenda.listBetween(ctx, {
		from: new Date(Math.min(...times) - MINUTE).toISOString(),
		to: new Date(Math.max(...times) + MINUTE).toISOString(),
	});
}

export function deadlineStates(
	deadlines: readonly DeadlineSummary[],
): Map<string, CivilDate> {
	return new Map(deadlines.map(({ id, dueOn }) => [id, dueOn]));
}

/** Devolve um teste de "este aviso ainda vale". Consulta cada módulo no máximo uma vez. */
export async function loadCurrentState(
	deps: { deadlines: DeadlinesApi; agenda: AgendaApi },
	ctx: RequestContext,
	subjects: readonly Subject[],
): Promise<(subject: Subject) => boolean> {
	const statesOf = (type: string) =>
		subjects.flatMap((subject) =>
			subject.type === type && subject.state ? [subject.state] : [],
		);
	const until = statesOf("deadline").sort().at(-1);
	const starts = statesOf("appointment");
	const [deadlines, appointments] = await Promise.all([
		until ? deps.deadlines.listPending(ctx, { until }) : [],
		starts.length > 0 ? appointmentsAround(deps.agenda, ctx, starts) : [],
	]);
	const current = new Map<string, string>([
		...deadlineStates(deadlines),
		...appointments
			.filter(isUpcoming)
			.map((item) => [item.id, startOf(item)] as const),
	]);
	return ({ id, state }) => current.get(id) === state;
}
