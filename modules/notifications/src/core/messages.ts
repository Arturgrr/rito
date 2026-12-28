import type {
	AppointmentSummary,
	DeadlineSummary,
	SyncStatus,
} from "@rito/contracts";
import { type CivilDate, daysBetween, today } from "@rito/module-kit";
import type { Alert } from "./alerts.ts";
import { paths } from "./links.ts";
import { dateText, endOfDay, plural, timeText } from "./text.ts";

/**
 * Textos dos avisos. `outsideText` sai do Rito: só tipo e data. Este módulo não sabe quais casos são
 * sigilosos, então nenhum título, nome, número de processo ou local vai para e-mail ou push.
 */
export const SOURCE_NAMES: Record<SyncStatus["source"], string> = {
	djen: "DJEN",
	datajud: "DataJud",
	eproc: "eproc",
	pje: "PJe",
};

const APPOINTMENT_NAMES: Record<AppointmentSummary["kind"], string> = {
	hearing: "Audiência",
	meeting: "Reunião",
	expert_examination: "Perícia",
	other: "Compromisso",
};

const DAY = 86_400_000;

/** Dia inteiro chega da agenda como meia-noite a meia-noite; mostrar "00:00" confundiria. */
export function isAllDay(startsAt: Date, endsAt: Date): boolean {
	return (
		timeText(startsAt) === "00:00" &&
		endsAt.getTime() - startsAt.getTime() >= DAY - 60_000
	);
}

export const whenText = (startsAt: Date, allDay = false) =>
	allDay
		? dateText(today(startsAt))
		: `${dateText(today(startsAt))} às ${timeText(startsAt)}`;

export const appointmentText = (
	item: Pick<AppointmentSummary, "kind" | "status" | "startsAt" | "endsAt">,
) => {
	const startsAt = new Date(item.startsAt);
	const allDay = isAllDay(startsAt, new Date(item.endsAt));
	return `${APPOINTMENT_NAMES[item.kind]} em ${whenText(startsAt, allDay)}${item.status === "proposed" ? ", ainda não confirmada na agenda" : ""}`;
};

export type DeadlineStage = "5" | "2" | "1" | "today" | "overdue";

/**
 * Usa o próximo marco já alcançado: se o servidor ficou parado no dia do aviso de 5 dias, ele sai com 4
 * ou 3 dias, em vez de ser pulado.
 */
export function deadlineStage(
	dueOn: CivilDate,
	on: CivilDate,
): DeadlineStage | null {
	const left = daysBetween(on, dueOn);
	if (left < 0) return "overdue";
	if (left === 0) return "today";
	if (left === 1) return "1";
	if (left === 2) return "2";
	return left <= 5 ? "5" : null;
}

export const deadlineBody = (
	deadline: Pick<DeadlineSummary, "title" | "warnings">,
) => [deadline.title, ...deadline.warnings].join("\n");

export function deadlineToReview(deadline: DeadlineSummary): Alert {
	const { id, dueOn } = deadline;
	const text = `Prazo proposto para ${dateText(dueOn)} espera sua conferência`;
	return {
		category: "deadline",
		dedupeKey: `deadline:${id}:${dueOn}:proposed`,
		title: text,
		body: deadlineBody(deadline),
		outsideText: `${text}.`,
		path: paths.deadline(id),
		subject: { type: "deadline", id, state: dueOn },
		needsRecheck: true,
		expiresAt: endOfDay(dueOn),
	};
}

export function deadlineReminder(
	deadline: DeadlineSummary,
	stage: DeadlineStage,
): Alert {
	const verb =
		stage === "overdue"
			? "Prazo vencido em"
			: stage === "today"
				? "Prazo vence hoje,"
				: "Prazo vence em";
	const text = `${verb} ${dateText(deadline.dueOn)}${deadline.status === "proposed" ? ". Ele ainda não foi conferido" : ""}`;
	return {
		category: "deadline",
		dedupeKey: `deadline:${deadline.id}:${deadline.dueOn}:${stage}`,
		title: text,
		body: deadlineBody(deadline),
		outsideText: `${text}.`,
		path: paths.deadline(deadline.id),
		subject: { type: "deadline", id: deadline.id, state: deadline.dueOn },
		needsRecheck: true,
		...(stage === "overdue" ? {} : { expiresAt: endOfDay(deadline.dueOn) }),
	};
}

export type AppointmentStage = "day" | "soon";

/** Dia inteiro começa à meia-noite; 15 horas antes são 9h da véspera. */
const ALL_DAY_HOURS = 15;

export function appointmentStage(
	item: Pick<AppointmentSummary, "startsAt" | "endsAt">,
	now: Date,
): AppointmentStage | null {
	const startsAt = new Date(item.startsAt);
	const allDay = isAllDay(startsAt, new Date(item.endsAt));
	const hours = (startsAt.getTime() - now.getTime()) / 3_600_000;
	if (hours <= 0 || hours > (allDay ? ALL_DAY_HOURS : 24)) return null;
	return hours <= 2 && !allDay ? "soon" : "day";
}

export function appointmentReminder(
	item: AppointmentSummary,
	stage: AppointmentStage,
): Alert {
	const startsAt = new Date(item.startsAt);
	const text = appointmentText(item);
	return {
		category: "appointment",
		dedupeKey: `appointment:${item.id}:${startsAt.toISOString()}:${stage}`,
		title: text,
		body: [item.title, item.location].filter(Boolean).join("\n"),
		outsideText: `${text}.`,
		path: paths.appointment(item.id),
		subject: {
			type: "appointment",
			id: item.id,
			state: startsAt.toISOString(),
		},
		needsRecheck: true,
		// Pode ter vindo de agente, e ninguém confirmou.
		inAppOnly: item.status === "proposed",
		expiresAt: startsAt,
	};
}

export const failedTasksText = (count: number) => ({
	title: `O Rito não conseguiu concluir ${plural(count, "tarefa interna", "tarefas internas")}`,
	consequence: "Prazos ou avisos podem estar faltando.",
});

/**
 * Frase simples para quem não é da área técnica. `null` se não há problema. Fonte opcional que nunca rodou
 * (DataJud sem chave, por exemplo) não é problema: um alarme falso por dia ensinaria a ignorar o do DJEN.
 */
export function syncProblemText(status: SyncStatus): string | null {
	const name = SOURCE_NAMES[status.source];
	if (status.status === "ok") return null;
	if (status.status === "never_ran") {
		if (status.source !== "djen") return null;
		return `O ${name} ainda não foi consultado nenhuma vez.${status.detail ? ` ${status.detail.slice(0, 200)}` : ""}`;
	}
	const since = status.lastSuccessAt
		? `desde ${whenText(new Date(status.lastSuccessAt))}`
		: "por completo";
	return `Não consegui consultar o ${name} ${since}. Pode haver novidade que o Rito ainda não viu: confira no site.`;
}

export const noticeCountText = (count: number, limit: number) =>
	count > limit
		? `Mais de ${limit} publicações esperando leitura`
		: `${plural(count, "publicação", "publicações")} esperando leitura`;
