import type { Transaction } from "@rito/db";
import type { CivilDate } from "@rito/module-kit";
import {
	and,
	asc,
	count,
	desc,
	eq,
	gte,
	ilike,
	inArray,
	isNotNull,
	isNull,
	lt,
	lte,
	ne,
	or,
	sql,
} from "drizzle-orm";
import {
	noticeCommunications,
	noticeHistory,
	notices,
} from "../database/schema/index.ts";

export type { NoticeDismiss } from "../database/schema/index.ts";
export type NoticeRecord = typeof notices.$inferSelect;
export type NewNotice = typeof notices.$inferInsert;
export type NoticeHistoryRecord = typeof noticeHistory.$inferSelect;
export type NewNoticeHistory = typeof noticeHistory.$inferInsert;
type NoticeChanges = Partial<Omit<NewNotice, "id" | "tenantId" | "version">>;

export interface NoticeFilter {
	handled?: boolean | undefined;
	courtCode?: string | undefined;
	from?: CivilDate | undefined;
	to?: CivilDate | undefined;
	caseId?: string | undefined;
	proceedingId?: string | undefined;
	text?: string | undefined;
}

/** O que faz duas publicações serem do mesmo ato. */
export interface NoticeAct {
	courtCode: string;
	cnjNumber: string;
	contentHash: string;
	availableOn: CivilDate;
}

export class NoticeRepository {
	readonly #tx: Transaction;

	constructor(tx: Transaction) {
		this.#tx = tx;
	}

	/** Uma gravação por vez no escritório, até o fim da transação. */
	async lockOffice(tenantId: string): Promise<void> {
		await this.#tx.execute(
			sql`select pg_advisory_xact_lock(hashtextextended(${`docket.notices:${tenantId}`}, 0))`,
		);
	}

	async findById(
		id: string,
		options: { lock?: boolean } = {},
	): Promise<NoticeRecord | undefined> {
		const query = this.#tx.select().from(notices).where(eq(notices.id, id));
		const [row] = await (options.lock ? query.for("update") : query);
		return row;
	}

	/** Das mais novas para as mais antigas. */
	list(
		filter: NoticeFilter,
		range: { limit: number; offset: number },
	): Promise<NoticeRecord[]> {
		return this.#tx
			.select()
			.from(notices)
			.where(matching(filter))
			.orderBy(desc(notices.availableOn), desc(notices.id))
			.limit(range.limit)
			.offset(range.offset);
	}

	async count(filter: NoticeFilter): Promise<number> {
		const [row] = await this.#tx
			.select({ total: count() })
			.from(notices)
			.where(matching(filter));
		return row?.total ?? 0;
	}

	async listUnhandledThrough(
		availableThrough: CivilDate,
		options: { lock?: boolean } = {},
	) {
		const query = this.#tx
			.select({
				id: notices.id,
				version: notices.version,
				availableOn: notices.availableOn,
			})
			.from(notices)
			.where(matching({ handled: false, to: availableThrough }))
			.orderBy(asc(notices.id));
		return options.lock ? query.for("update") : query;
	}

	/** Só marca se ainda está na versão lida e ninguém a tratou. */
	async markHandled(
		id: string,
		version: number,
		handling: { at: Date; userId: string; note: string | null },
	): Promise<NoticeRecord | undefined> {
		const [row] = await this.#tx
			.update(notices)
			.set({
				handledAt: handling.at,
				handledBy: handling.userId,
				handledNote: handling.note,
			})
			.where(
				and(
					eq(notices.id, id),
					eq(notices.version, version),
					isNull(notices.handledAt),
				),
			)
			.returning();
		return row;
	}

	/** Para linhas já travadas por `listUnhandledThrough`. */
	async markAllHandled(
		ids: readonly string[],
		handling: { at: Date; userId: string; note: string },
	): Promise<void> {
		await this.#tx
			.update(notices)
			.set({
				handledAt: handling.at,
				handledBy: handling.userId,
				handledNote: handling.note,
			})
			.where(inArray(notices.id, [...ids]));
	}

	/** Só desmarca se está tratada. */
	async markUnhandled(id: string): Promise<NoticeRecord | undefined> {
		const [row] = await this.#tx
			.update(notices)
			.set({ handledAt: null, handledBy: null, handledNote: null })
			.where(and(eq(notices.id, id), isNotNull(notices.handledAt)))
			.returning();
		return row;
	}

	/** Volta para não tratada e sobe a versão, para ninguém dar como tratado um texto que não leu. */
	async reopenChanged(id: string): Promise<void> {
		await this.#tx
			.update(notices)
			.set({
				version: sql`${notices.version} + 1`,
				handledAt: null,
				handledBy: null,
				handledNote: null,
			})
			.where(eq(notices.id, id));
	}

	async create(values: NewNotice): Promise<NoticeRecord> {
		const [row] = await this.#tx.insert(notices).values(values).returning();
		if (!row) throw new Error("notice insert returned nothing");
		return row;
	}

	async update(
		id: string,
		changes: NoticeChanges,
	): Promise<NoticeRecord | undefined> {
		const [row] = await this.#tx
			.update(notices)
			.set(changes)
			.where(eq(notices.id, id))
			.returning();
		return row;
	}

	/** `false` se já estava nesta situação. */
	async changeStatus(
		id: string,
		status: NoticeRecord["status"],
	): Promise<boolean> {
		const moved = await this.#tx
			.update(notices)
			.set({ status })
			.where(and(eq(notices.id, id), ne(notices.status, status)))
			.returning({ id: notices.id });
		return moved.length > 0;
	}

	/** Publicação ativa do mesmo ato, no mesmo dia, com tipo, documento, órgão e link iguais. */
	async findCopyOf(
		act: NoticeAct &
			Pick<NoticeRecord, "kind" | "documentType" | "court" | "link">,
	): Promise<string | undefined> {
		const [row] = await this.#tx
			.select({ id: notices.id })
			.from(notices)
			.where(
				and(
					eq(notices.status, "active"),
					eq(notices.cnjNumber, act.cnjNumber),
					eq(notices.courtCode, act.courtCode),
					eq(notices.contentHash, act.contentHash),
					eq(notices.availableOn, act.availableOn),
					eq(notices.kind, act.kind),
					sql`(${notices.documentType}, ${notices.court}, ${notices.link}) is not distinct from (${act.documentType}::text, ${act.court}::text, ${act.link}::text)`,
				),
			)
			.limit(1);
		return row?.id;
	}

	/** A mais nova do mesmo ato em dia anterior, ou cancelada no mesmo dia. */
	async findRepublishedBy(act: NoticeAct): Promise<string | undefined> {
		const [row] = await this.#tx
			.select({ id: notices.id })
			.from(notices)
			.where(
				and(
					eq(notices.cnjNumber, act.cnjNumber),
					eq(notices.courtCode, act.courtCode),
					eq(notices.contentHash, act.contentHash),
					or(
						lt(notices.availableOn, act.availableOn),
						and(
							eq(notices.availableOn, act.availableOn),
							eq(notices.status, "cancelled"),
						),
					),
				),
			)
			.orderBy(desc(notices.availableOn), desc(notices.id))
			.limit(1);
		return row?.id;
	}

	/**
	 * Liga ao processo, inclusive quando ele muda de caso, e devolve só as que mudaram. Vínculo escolhido por
	 * pessoa fica, a não ser que seja com este mesmo processo: aí segue o caso dele.
	 */
	linkToProceeding(proceeding: {
		id: string;
		caseId: string;
		cnjNumber: string;
	}): Promise<NoticeRecord[]> {
		return this.#tx
			.update(notices)
			.set({
				proceedingId: proceeding.id,
				caseId: proceeding.caseId,
				sealReportedAt: sql`case when ${notices.proceedingId} = ${proceeding.id} then ${notices.sealReportedAt} end`,
			})
			.where(
				and(
					or(
						and(
							eq(notices.cnjNumber, proceeding.cnjNumber),
							isNull(notices.linkedBy),
						),
						eq(notices.proceedingId, proceeding.id),
					),
					sql`(${notices.proceedingId}, ${notices.caseId}) is distinct from (${proceeding.id}::uuid, ${proceeding.caseId}::uuid)`,
				),
			)
			.returning();
	}

	/** Tira a dúvida sobre de quem são as publicações destas comunicações do DJEN. */
	async confirmOwnership(externalIds: readonly string[]): Promise<void> {
		if (externalIds.length === 0) return;
		const confirmed = this.#tx
			.select({ id: noticeCommunications.noticeId })
			.from(noticeCommunications)
			.where(
				and(
					eq(noticeCommunications.source, "djen"),
					inArray(noticeCommunications.externalId, [...externalIds]),
				),
			);
		await this.#tx
			.update(notices)
			.set({ ownershipDoubtful: false })
			.where(
				and(
					eq(notices.ownershipDoubtful, true),
					inArray(notices.id, confirmed),
				),
			);
	}

	/** Processos com publicação em segredo que o módulo de casos ainda não soube. */
	listUnreportedSecrets() {
		return this.#tx
			.selectDistinct({
				proceedingId: notices.proceedingId,
				caseId: notices.caseId,
			})
			.from(notices)
			.where(
				and(
					eq(notices.secret, true),
					isNull(notices.sealReportedAt),
					isNotNull(notices.proceedingId),
				),
			);
	}

	async markSecretReported(proceedingId: string, at: Date): Promise<void> {
		await this.#tx
			.update(notices)
			.set({ sealReportedAt: at })
			.where(
				and(
					eq(notices.proceedingId, proceedingId),
					eq(notices.secret, true),
					isNull(notices.sealReportedAt),
				),
			);
	}

	listHistory(noticeId: string): Promise<NoticeHistoryRecord[]> {
		return this.#tx
			.select()
			.from(noticeHistory)
			.where(eq(noticeHistory.noticeId, noticeId))
			.orderBy(asc(noticeHistory.id));
	}

	async addHistory(...entries: NewNoticeHistory[]): Promise<void> {
		await this.#tx.insert(noticeHistory).values(entries);
	}
}

function matching(filter: NoticeFilter) {
	const pattern = filter.text
		? `%${filter.text.replace(/[\\%_]/g, "\\$&")}%`
		: null;
	const digits = filter.text?.replace(/[.\-\s]/g, "") ?? "";
	return and(
		filter.handled === undefined
			? undefined
			: filter.handled
				? isNotNull(notices.handledAt)
				: isNull(notices.handledAt),
		filter.courtCode ? eq(notices.courtCode, filter.courtCode) : undefined,
		filter.from ? gte(notices.availableOn, filter.from) : undefined,
		filter.to ? lte(notices.availableOn, filter.to) : undefined,
		filter.caseId ? eq(notices.caseId, filter.caseId) : undefined,
		filter.proceedingId
			? eq(notices.proceedingId, filter.proceedingId)
			: undefined,
		pattern
			? or(
					ilike(notices.text, pattern),
					ilike(notices.court, pattern),
					ilike(notices.kind, pattern),
					/^\d{4,20}$/.test(digits)
						? ilike(notices.cnjNumber, `%${digits}%`)
						: undefined,
				)
			: undefined,
	);
}
