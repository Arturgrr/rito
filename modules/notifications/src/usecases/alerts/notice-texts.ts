import type { noticeChanged, noticeReceived } from "@rito/contracts";
import type { z } from "zod";
import type { OldNotices } from "../../repositories/old-arrival-repository.ts";
import { formatCnj, plural, shortDate } from "../text.ts";

export const NOTICE_CHANGES: Record<
	z.output<typeof noticeChanged.schema>["change"],
	string
> = {
	rectified: "alterou uma publicação",
	cancelled: "cancelou uma publicação",
	reactivated: "reativou uma publicação que tinha cancelado",
};

export function noticeBody(
	notice: Pick<
		z.output<typeof noticeReceived.schema>,
		"kind" | "cnjNumber" | "publishedOn"
	>,
): string {
	return [
		`${notice.kind}, publicada em ${shortDate(notice.publishedOn)}`,
		notice.cnjNumber && `Processo ${formatCnj(notice.cnjNumber)}`,
	]
		.filter(Boolean)
		.join("\n");
}

export const noticeCountText = (count: number, limit: number) =>
	count > limit
		? `Mais de ${limit} publicações esperando leitura`
		: `${plural(count, "publicação", "publicações")} esperando leitura`;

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
