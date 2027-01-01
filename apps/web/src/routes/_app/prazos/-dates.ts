import { formatCnj } from "@/lib/format.ts";
import { describeDue } from "@/lib/relative-date.ts";
import type { Deadline } from "./-queries.ts";

type Dated = Pick<Deadline, "status" | "dueOn" | "earliestOn" | "alternative">;

/**
 * O que dizer da data de um prazo. Enquanto ninguém confirma e há duas datas possíveis, vale a mais cedo, e a
 * outra (`later`) só acompanha: quem lê depressa nunca pode achar que tem mais tempo do que tem.
 */
export function describeDates(
	{ status, dueOn, earliestOn, alternative }: Dated,
	today: string,
): { date: string; when: string; later: string | null } {
	const date = status === "proposed" ? earliestOn : dueOn;
	const latest = [dueOn, alternative?.dueOn ?? dueOn].sort().at(-1) ?? dueOn;
	const later = status === "proposed" && latest > date ? latest : null;
	const when = describeDue(date, today);
	return {
		date,
		when: later
			? when
					.replace(/^vence /, "pode vencer ")
					.replace(/^venceu /, "pode ter vencido ")
			: when,
		later,
	};
}

/** De qual processo é o prazo: o caso, ou o número e o tribunal se ele ainda não está em caso nenhum. */
export function describeOrigin({
	caseId,
	caseTitle,
	cnjNumber,
	courtCode,
}: Pick<Deadline, "caseId" | "caseTitle" | "cnjNumber" | "courtCode">): string {
	if (caseId) return caseTitle ?? "Caso vinculado";
	const process = cnjNumber && `Processo ${formatCnj(cnjNumber)}`;
	const known = [process, courtCode].filter(Boolean).join(", ");
	return known ? `${known}. Sem caso` : "Sem caso vinculado";
}

/**
 * "Analisar publicação" só pede leitura. Outro nome em item para ler ("Conferir prazo: …") quer dizer que o
 * Rito viu sinal de prazo e não conseguiu calcular.
 */
export const mayBeRealDeadline = ({ title }: Pick<Deadline, "title">) =>
	!title.startsWith("Analisar publicação");
