import type {
	AppointmentSummary,
	DeadlineSummary,
	SyncStatus,
} from "@rito/contracts";
import { type CivilDate, daysBetween, today } from "@rito/module-kit";
import type { Alert } from "./alerts.ts";
import { paths } from "./links.ts";
import {
	dateText,
	endOfDay,
	formatCnj,
	plural,
	shortDate,
	timeText,
} from "./text.ts";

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

const hasTwoDates = ({
	earliestOn,
	dueOn,
}: Pick<DeadlineSummary, "earliestOn" | "dueOn">) => earliestOn !== dueOn;

/** As datas de que o aviso fala. Começa pela mais cedo, então ordena e compara com data simples. */
export const deadlineState = (
	deadline: Pick<DeadlineSummary, "earliestOn" | "dueOn">,
) =>
	hasTwoDates(deadline)
		? `${deadline.earliestOn}/${deadline.dueOn}`
		: deadline.dueOn;

/** Uma pessoa confirmou? Então é prazo, mesmo que o Rito não tenha achado um no texto. */
export const isReading = (
	deadline: Pick<DeadlineSummary, "needsReading" | "status">,
) => deadline.needsReading && deadline.status === "proposed";

/** Enquanto ninguém confirma qual das datas vale, a mais cedo vem primeiro. */
export function twoDatesText(
	{ earliestOn, dueOn }: Pick<DeadlineSummary, "earliestOn" | "dueOn">,
	on: CivilDate,
): string {
	const [first, last] = [shortDate(earliestOn), shortDate(dueOn)];
	if (earliestOn > on)
		return `Prazo pode vencer já em ${first} (ou em ${last})`;
	if (earliestOn === on) {
		return `Prazo pode vencer hoje, ${first} (ou em ${last})`;
	}
	const other =
		dueOn > on ? "vence em " : dueOn === on ? "vence hoje, " : "em ";
	return `Prazo pode ter vencido em ${first} (ou ${other}${last})`;
}

/** Os alertas inteiros ficam na tela do prazo; na lista de avisos, só o sinal de que existem. */
export const deadlineBody = (
	deadline: Pick<DeadlineSummary, "title" | "cnjNumber" | "warnings">,
) =>
	[
		deadline.title,
		...(deadline.cnjNumber
			? [`Processo ${formatCnj(deadline.cnjNumber)}`]
			: []),
		...(deadline.warnings.length > 0 ? ["Há avisos para conferir"] : []),
	].join("\n");

function deadlineAlert(
	deadline: DeadlineSummary,
	text: { title: string; outsideText: string },
	about: { date: CivilDate; stage: string },
): Alert {
	const { id } = deadline;
	return {
		category: "deadline",
		dedupeKey: `deadline:${id}:${about.date}:${about.stage}`,
		...text,
		body: deadlineBody(deadline),
		path: paths.deadline(id),
		subject: { type: "deadline", id, state: deadlineState(deadline) },
		needsRecheck: true,
		...(about.stage === "overdue" ? {} : { expiresAt: endOfDay(about.date) }),
	};
}

const sentence = (title: string) => ({ title, outsideText: `${title}.` });

const toConfirm = (deadline: DeadlineSummary, on: CivilDate) => {
	const text = `${twoDatesText(deadline, on)}. Confira e confirme.`;
	return { title: text, outsideText: text };
};

const readingText = ({ dueOn }: DeadlineSummary) =>
	`Publicação para ler, com data provisória de ${dateText(dueOn)}`;

export function deadlineToReview(
	deadline: DeadlineSummary,
	on: CivilDate,
): Alert {
	const { earliestOn, dueOn } = deadline;
	const text = isReading(deadline)
		? sentence(readingText(deadline))
		: hasTwoDates(deadline)
			? toConfirm(deadline, on)
			: sentence(
					`Prazo proposto para ${dateText(dueOn)} espera sua conferência`,
				);
	const alert = deadlineAlert(deadline, text, {
		date: earliestOn < on ? dueOn : earliestOn,
		stage: "proposed",
	});
	// Mudar só a segunda data também precisa avisar.
	return {
		...alert,
		dedupeKey: `deadline:${deadline.id}:${deadlineState(deadline)}:proposed`,
	};
}

export interface DeadlineMilestone {
	date: CivilDate;
	stage: DeadlineStage;
}

/** Conta pela data mais cedo. Se ela passou e ninguém confirmou, a outra ainda pode ser a certa: lembra dela. */
export function deadlineMilestone(
	{ earliestOn, dueOn }: Pick<DeadlineSummary, "earliestOn" | "dueOn">,
	on: CivilDate,
): DeadlineMilestone | null {
	const stage = deadlineStage(earliestOn, on);
	if (stage === "overdue") {
		const later = deadlineStage(dueOn, on);
		if (later) return { date: dueOn, stage: later };
	}
	return stage && { date: earliestOn, stage };
}

export function deadlineReminder(
	deadline: DeadlineSummary,
	on: CivilDate,
	milestone: DeadlineMilestone,
): Alert {
	const { stage } = milestone;
	const verb =
		stage === "overdue"
			? "Prazo vencido em"
			: stage === "today"
				? "Prazo vence hoje,"
				: "Prazo vence em";
	return deadlineAlert(
		deadline,
		hasTwoDates(deadline)
			? toConfirm(deadline, on)
			: sentence(
					`${verb} ${dateText(deadline.dueOn)}${deadline.status === "proposed" ? ". Ele ainda não foi conferido" : ""}`,
				),
		milestone,
	);
}

export const deadlineMovedText = (deadline: DeadlineSummary, on: CivilDate) =>
	sentence(
		isReading(deadline)
			? readingText(deadline)
			: `A data deste prazo mudou. ${hasTwoDates(deadline) ? twoDatesText(deadline, on) : `Agora vence em ${dateText(deadline.dueOn)}`}`,
	);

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

export const readingsText = (count: number, earliest: CivilDate) =>
	sentence(
		count === 1
			? `Há publicação para ler: pode ter prazo até ${shortDate(earliest)}`
			: `Há ${count} publicações para ler: a mais urgente pode ter prazo até ${shortDate(earliest)}`,
	);

export interface OldNotices {
	count: number;
	from: CivilDate;
	to: CivilDate;
}

const oldNoticesRange = ({ from, to }: OldNotices) =>
	from === to
		? `de ${shortDate(from)}`
		: `de ${shortDate(from)} a ${shortDate(to)}`;

const REVIEW_OLD = "Veja o que ainda precisa de você.";

export function oldNoticesText(old: OldNotices) {
	const title = `${old.count === 1 ? "Chegou 1 publicação antiga" : `Chegaram ${old.count} publicações antigas`}, ${oldNoticesRange(old)}`;
	return { title, body: REVIEW_OLD, outsideText: `${title}. ${REVIEW_OLD}` };
}

export const waitingOldNoticesText = (old: OldNotices) =>
	`Entre elas, ${plural(old.count, "publicação que já chegou antiga", "publicações que já chegaram antigas")}, ${oldNoticesRange(old)}. ${REVIEW_OLD}`;
