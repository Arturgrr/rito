import type { DeadlineSummary } from "@rito/contracts";
import { type CivilDate, daysBetween } from "@rito/module-kit";
import { paths } from "../links.ts";
import { dateText, endOfDay, formatCnj, shortDate } from "../text.ts";
import type { Alert } from "./raise-alerts.ts";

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

export const readingsText = (count: number, earliest: CivilDate) =>
	sentence(
		count === 1
			? `Há publicação para ler: pode ter prazo até ${shortDate(earliest)}`
			: `Há ${count} publicações para ler: a mais urgente pode ter prazo até ${shortDate(earliest)}`,
	);
