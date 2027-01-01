import {
	noticeChanged,
	noticeLinked,
	noticeReceived,
	type ProceedingSummary,
} from "@rito/contracts";
import type { UnitOfWork } from "@rito/db";
import type { CivilDate, RequestContext } from "@rito/module-kit";
import type { CourtCommunication } from "../../providers/djen-provider.ts";
import {
	type NewNoticeHistory,
	type NoticeRecord,
	NoticeRepository,
} from "../../repositories/notice-repository.ts";

export type NoticeOrigin = NoticeRecord["origin"];

/** Comunicação com o que os outros módulos sabem dela, pronta para gravar. */
export interface PreparedCommunication {
	item: CourtCommunication;
	publishedOn: CivilDate;
	dateWarnings: string[];
	proceeding: Pick<ProceedingSummary, "id" | "caseId"> | null;
	/** O segredo que esta comunicação indica já fechou o processo no módulo de casos. */
	sealReported: boolean;
	/** Só se sabe que veio por uma OAB parecida. */
	ownershipDoubtful: boolean;
}

export const contentOf = ({
	item,
	publishedOn,
	dateWarnings,
}: PreparedCommunication) => ({
	courtCode: item.courtCode,
	cnjNumber: item.cnjNumber,
	rawNumber: item.rawNumber,
	availableOn: item.availableOn,
	publishedOn,
	dateWarnings,
	kind: item.kind,
	documentType: item.documentType,
	className: item.className,
	medium: item.medium,
	court: item.court,
	text: item.text,
	link: item.link,
	contentHash: item.contentHash,
	secret: item.secret,
});

export const communicationOf = (item: CourtCommunication) => ({
	certificateHash: item.certificateHash,
	number: item.number,
	link: item.link,
	recipients: item.recipients,
	lawyers: item.lawyers,
	rawHash: item.rawHash,
	cancelled: item.cancelled,
	cancelledOn: item.cancelledOn,
	cancelReason: item.cancelReason,
});

/** Publicação nova, com o aviso dela. */
export async function createNotice(
	ctx: RequestContext,
	uow: UnitOfWork,
	origin: NoticeOrigin,
	entry: PreparedCommunication,
	now: Date,
): Promise<string> {
	const { item, proceeding } = entry;
	const notices = new NoticeRepository(uow.tx);
	const republished =
		item.cnjNumber && item.text
			? await notices.findRepublishedBy({ ...item, cnjNumber: item.cnjNumber })
			: undefined;
	const row = await notices.create({
		...contentOf(entry),
		tenantId: ctx.tenantId,
		origin,
		status: item.cancelled ? "cancelled" : "active",
		ownershipDoubtful: entry.ownershipDoubtful,
		proceedingId: proceeding?.id ?? null,
		caseId: proceeding?.caseId ?? null,
		sealReportedAt: entry.sealReported ? now : null,
		announcedAt: item.cancelled ? null : now,
		republicationOf: republished ?? null,
	});
	// A que chega já cancelada só é anunciada se o tribunal a reativar.
	if (row.announcedAt) await publishReceived(uow, row);
	return row.id;
}

/** Volta para "não tratada": quem tratou leu outra coisa. É o lado seguro, e só o tribunal provoca isso. */
export async function recordCourtChange(
	ctx: RequestContext,
	uow: UnitOfWork,
	noticeId: string,
	change: Pick<NewNoticeHistory, "action" | "note" | "previous">,
): Promise<void> {
	const notices = new NoticeRepository(uow.tx);
	await notices.reopenChanged(noticeId);
	await notices.addHistory({ ...change, tenantId: ctx.tenantId, noticeId });
}

/** Histórico e aviso de que a publicação mudou de caso. `userId` nulo: foi o Rito, sozinho. */
export async function recordLink(
	ctx: RequestContext,
	uow: UnitOfWork,
	row: NoticeRecord,
	userId: string | null,
): Promise<void> {
	await new NoticeRepository(uow.tx).addHistory({
		tenantId: ctx.tenantId,
		noticeId: row.id,
		action: row.caseId ? "linked" : "unlinked",
		userId,
	});
	await publishLink(uow, row);
}

export const publishLink = (uow: UnitOfWork, row: NoticeRecord) =>
	uow.publish(noticeLinked, {
		noticeId: row.id,
		caseId: row.caseId,
		proceedingId: row.proceedingId,
		// Processo escolhido por pessoa e que mudou de caso: a escolha continua valendo.
		chosenByPerson: row.linkedBy !== null,
		secret: row.secret,
	});

export const publishReceived = (uow: UnitOfWork, row: NoticeRecord) =>
	uow.publish(noticeReceived, eventOf(row));

export const publishChange = (
	uow: UnitOfWork,
	row: NoticeRecord,
	change: "rectified" | "cancelled" | "reactivated",
	reason: string | null,
) => uow.publish(noticeChanged, { ...eventOf(row), change, reason });

const eventOf = (row: NoticeRecord) => ({
	noticeId: row.id,
	courtCode: row.courtCode,
	cnjNumber: row.cnjNumber,
	proceedingId: row.proceedingId,
	caseId: row.caseId,
	availableOn: row.availableOn,
	publishedOn: row.publishedOn,
	kind: row.kind,
	court: row.court,
	text: row.text,
	secret: row.secret,
	republicationOf: row.republicationOf,
});
