import type { NoticeSummary } from "@rito/contracts";
import { hideTaxIds, type RequestContext } from "@rito/module-kit";
import type { NoticeRecord } from "../../repositories/notice-repository.ts";
import type { NoticeDetail } from "./load-notice.ts";

const EXCERPT_LENGTH = 280;

function excerptOf(text: string): string {
	const line = text.replace(/\s+/g, " ").trim();
	return line.length > EXCERPT_LENGTH
		? `${line.slice(0, EXCERPT_LENGTH).trimEnd()}…`
		: line;
}

/** Como a publicação aparece na trilha: pelo processo, ou só pelo tribunal se não houver número. */
export const nameOf = (notice: {
	courtCode: string;
	cnjNumber: string | null;
}) =>
	notice.cnjNumber
		? `Publicação do processo ${notice.cnjNumber.replace(
				/^(\d{7})(\d{2})(\d{4})(\d)(\d{2})(\d{4})$/,
				"$1-$2.$3.$4.$5.$6",
			)} (${notice.courtCode})`
		: `Publicação do ${notice.courtCode}`;

/** "Confira se é sua." Ligada a um caso, já se sabe que é do escritório. */
export const isDoubtful = (notice: NoticeRecord) =>
	notice.ownershipDoubtful && notice.caseId === null;

/** Texto como este autor pode ver: agente de IA não recebe CPF nem CNPJ. */
export const textFor = (ctx: RequestContext, text: string) =>
	ctx.actor.kind === "agent" ? hideTaxIds(text) : text;

export function toNoticeSummary(
	ctx: RequestContext,
	row: NoticeRecord,
): NoticeSummary {
	return {
		id: row.id,
		courtCode: row.courtCode,
		cnjNumber: row.cnjNumber,
		caseId: row.caseId,
		availableOn: row.availableOn,
		publishedOn: row.publishedOn,
		kind: row.kind,
		handled: row.handledAt !== null,
		excerpt: excerptOf(textFor(ctx, row.text)),
	};
}

export function toNoticeItem(
	ctx: RequestContext,
	row: NoticeRecord,
	caseTitle: string | null,
) {
	return {
		...toNoticeSummary(ctx, row),
		caseTitle,
		origin: row.origin,
		status: row.status,
		proceedingId: row.proceedingId,
		court: row.court,
		secret: row.secret,
		ownershipDoubtful: isDoubtful(row),
		republicationOf: row.republicationOf,
	};
}

export function toNoticeDetail(
	ctx: RequestContext,
	{ notice, caseTitle, communications, history }: NoticeDetail,
) {
	return {
		...toNoticeItem(ctx, notice, caseTitle),
		rawNumber: notice.rawNumber,
		version: notice.version,
		dateWarnings: notice.dateWarnings,
		documentType: notice.documentType,
		className: notice.className,
		medium: notice.medium,
		text: notice.text,
		link: notice.link,
		handledAt: notice.handledAt?.toISOString() ?? null,
		handledBy: notice.handledBy,
		handledNote: notice.handledNote,
		communications,
		history: history.map((entry) => ({
			action: entry.action,
			at: entry.createdAt.toISOString(),
			userId: entry.userId,
			note: entry.note,
			dismiss: entry.dismiss,
			previous: entry.previous,
		})),
	};
}
