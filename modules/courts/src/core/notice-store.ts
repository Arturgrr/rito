import {
	type CasesApi,
	type DeadlinesApi,
	noticeReceived,
	type ProceedingSummary,
} from "@rito/contracts";
import type { ModuleDb, Transaction, UnitOfWork } from "@rito/db";
import {
	addDays,
	type CivilDate,
	type Logger,
	type RequestContext,
	weekday,
} from "@rito/module-kit";
import { and, desc, eq, inArray, isNull, lt, or, sql } from "drizzle-orm";
import {
	type noticeAction,
	noticeCommunications,
	noticeHistory,
	notices,
	type PreviousContent,
} from "../persistence/schema.ts";
import type { Clock } from "./clock.ts";
import type { CourtCommunication } from "./djen-client.ts";

export type NoticeRow = typeof notices.$inferSelect;
type Origin = NoticeRow["origin"];

export interface PreparedCommunication {
	item: CourtCommunication;
	publishedOn: CivilDate;
	dateWarnings: string[];
	proceeding: Pick<ProceedingSummary, "id" | "caseId"> | null;
}

export type NoticeStore = ReturnType<typeof createNoticeStore>;

export function createNoticeStore(input: {
	db: ModuleDb;
	cases: CasesApi;
	deadlines: DeadlinesApi;
	clock: Clock;
	logger: Logger;
}) {
	const { db, cases, deadlines, clock, logger } = input;

	/**
	 * Data de publicação. Se o módulo de prazos falhar, a publicação não pode se perder: usa a data mais
	 * cedo possível e avisa.
	 */
	async function publicationDate(
		ctx: RequestContext,
		courtCode: string,
		availableOn: CivilDate,
	) {
		try {
			const result = await deadlines.publicationDate(ctx, {
				courtCode,
				availableOn,
			});
			return {
				publishedOn: result.publishedOn,
				dateWarnings: result.warnings,
			};
		} catch (error) {
			logger.error({ err: error, courtCode }, "publication date unavailable");
			let day = addDays(availableOn, 1);
			while (weekday(day) === 0 || weekday(day) === 6) day = addDays(day, 1);
			return {
				publishedOn: day,
				dateWarnings: [
					"Data de publicação calculada sem o calendário do tribunal: pode haver feriado. Confira.",
				],
			};
		}
	}

	async function findProceeding(ctx: RequestContext, cnj: string) {
		try {
			return await cases.findProceedingByCnj(ctx, cnj);
		} catch (error) {
			// Sem vínculo a publicação ainda aparece; a rotina vincula depois.
			logger.error({ err: error }, "proceeding lookup failed");
			return null;
		}
	}

	return {
		/** Consulta os outros módulos ANTES da transação de gravação. */
		async prepare(
			ctx: RequestContext,
			items: readonly CourtCommunication[],
		): Promise<PreparedCommunication[]> {
			const dates = new Map<
				string,
				Awaited<ReturnType<typeof publicationDate>>
			>();
			const proceedings = new Map<string, ProceedingSummary | null>();
			const prepared: PreparedCommunication[] = [];
			for (const item of items) {
				const { courtCode, availableOn, cnjNumber } = item;
				const key = `${courtCode} ${availableOn}`;
				const date =
					dates.get(key) ??
					(await publicationDate(ctx, courtCode, availableOn));
				dates.set(key, date);
				if (cnjNumber && !proceedings.has(cnjNumber)) {
					proceedings.set(cnjNumber, await findProceeding(ctx, cnjNumber));
				}
				prepared.push({
					item,
					...date,
					proceeding: cnjNumber ? (proceedings.get(cnjNumber) ?? null) : null,
				});
			}
			return prepared;
		},

		/** Só o que é novo ou mudou desde a última leitura. */
		async pending(
			ctx: RequestContext,
			items: readonly CourtCommunication[],
		): Promise<CourtCommunication[]> {
			const unique = new Map(items.map((item) => [item.externalId, item]));
			if (unique.size === 0) return [];
			const known = await db.run(ctx, ({ tx }) =>
				tx
					.select({
						externalId: noticeCommunications.externalId,
						rawHash: noticeCommunications.rawHash,
						cancelled: noticeCommunications.cancelled,
					})
					.from(noticeCommunications)
					.where(
						and(
							eq(noticeCommunications.source, "djen"),
							inArray(noticeCommunications.externalId, [...unique.keys()]),
						),
					),
			);
			for (const row of known) {
				const item = unique.get(row.externalId);
				if (item?.rawHash === row.rawHash && item.cancelled === row.cancelled) {
					unique.delete(row.externalId);
				}
			}
			// Da mais antiga para a mais nova, para a republicação achar a primeira.
			return [...unique.values()].sort(
				(a, b) =>
					a.availableOn.localeCompare(b.availableOn) ||
					Number(a.externalId) - Number(b.externalId),
			);
		},

		/** Grava dentro da transação de quem chama. Devolve quantas publicações novas apareceram. */
		async save(
			ctx: RequestContext,
			uow: UnitOfWork,
			origin: Origin,
			prepared: readonly PreparedCommunication[],
		): Promise<number> {
			if (prepared.length === 0) return 0;
			await lockNotices(uow.tx, ctx);
			let added = 0;
			for (const entry of prepared) {
				const outcome = await saveOne(ctx, uow, origin, entry, clock.now());
				if (outcome === "added") added += 1;
			}
			return added;
		},

		/** Liga publicações que chegaram antes do cadastro do processo. */
		async linkByCnj(
			tx: Transaction,
			proceeding: { id: string; caseId: string; cnjNumber: string },
		): Promise<void> {
			await tx
				.update(notices)
				.set({ proceedingId: proceeding.id, caseId: proceeding.caseId })
				.where(
					and(
						eq(notices.cnjNumber, proceeding.cnjNumber),
						isNull(notices.proceedingId),
						isNull(notices.linkedBy),
					),
				);
		},
	};
}

/** Uma gravação por vez no escritório: a mesma comunicação pode chegar por duas consultas simultâneas. */
async function lockNotices(tx: Transaction, ctx: RequestContext) {
	await tx.execute(
		sql`select pg_advisory_xact_lock(hashtextextended(${`courts.notices:${ctx.tenantId}`}, 0))`,
	);
}

async function saveOne(
	ctx: RequestContext,
	uow: UnitOfWork,
	origin: Origin,
	entry: PreparedCommunication,
	now: Date,
): Promise<"added" | "merged" | "changed" | "unchanged"> {
	const { tx } = uow;
	const { item } = entry;
	const [known] = await tx
		.select()
		.from(noticeCommunications)
		.where(
			and(
				eq(noticeCommunications.source, origin),
				eq(noticeCommunications.externalId, item.externalId),
			),
		);
	if (known) {
		if (known.rawHash === item.rawHash && known.cancelled === item.cancelled) {
			return "unchanged";
		}
		return changeCommunication(ctx, uow, origin, entry, known, now);
	}
	const copyOf = await findCopy(tx, item);
	if (copyOf) {
		await insertCommunication(ctx, tx, origin, item, copyOf);
		return "merged";
	}
	const noticeId = await insertNotice(ctx, uow, origin, entry, now);
	await insertCommunication(ctx, tx, origin, item, noticeId);
	return "added";
}

/**
 * Cópia: o mesmo ato, no mesmo dia, com texto e documento iguais (uma por parte intimada). Texto igual em
 * outro dia é republicação e vira publicação nova. Sem número de processo não dá para afirmar nada.
 */
async function findCopy(
	tx: Transaction,
	item: CourtCommunication,
): Promise<string | null> {
	if (!item.cnjNumber || !item.text || item.cancelled) return null;
	const [row] = await tx
		.select({ id: notices.id })
		.from(notices)
		.where(
			and(
				eq(notices.status, "active"),
				eq(notices.cnjNumber, item.cnjNumber),
				eq(notices.courtCode, item.courtCode),
				eq(notices.contentHash, item.contentHash),
				eq(notices.availableOn, item.availableOn),
				eq(notices.kind, item.kind),
				item.link
					? or(eq(notices.link, item.link), eq(notices.origin, "manual"))
					: undefined,
			),
		)
		.limit(1);
	return row?.id ?? null;
}

async function findRepublished(
	tx: Transaction,
	item: CourtCommunication,
): Promise<string | null> {
	if (!item.cnjNumber || !item.text) return null;
	const [row] = await tx
		.select({ id: notices.id })
		.from(notices)
		.where(
			and(
				eq(notices.cnjNumber, item.cnjNumber),
				eq(notices.courtCode, item.courtCode),
				eq(notices.contentHash, item.contentHash),
				or(
					lt(notices.availableOn, item.availableOn),
					and(
						eq(notices.availableOn, item.availableOn),
						eq(notices.status, "cancelled"),
					),
				),
			),
		)
		.orderBy(desc(notices.availableOn), desc(notices.id))
		.limit(1);
	return row?.id ?? null;
}

const contentColumns = ({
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

async function insertNotice(
	ctx: RequestContext,
	uow: UnitOfWork,
	origin: Origin,
	entry: PreparedCommunication,
	now: Date,
): Promise<string> {
	const [row] = await uow.tx
		.insert(notices)
		.values({
			...contentColumns(entry),
			tenantId: ctx.tenantId,
			origin,
			status: entry.item.cancelled ? "cancelled" : "active",
			proceedingId: entry.proceeding?.id ?? null,
			caseId: entry.proceeding?.caseId ?? null,
			republicationOf: await findRepublished(uow.tx, entry.item),
		})
		.returning();
	if (!row) throw new Error("notice insert returned nothing");
	if (row.status === "active") await announce(uow, row, now);
	return row.id;
}

/** Uma vez por publicação. A que chega já cancelada só é anunciada se o tribunal a reativar. */
async function announce(uow: UnitOfWork, row: NoticeRow, now: Date) {
	await uow.tx
		.update(notices)
		.set({ announcedAt: now })
		.where(eq(notices.id, row.id));
	await uow.publish(noticeReceived, {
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
		republicationOf: row.republicationOf,
	});
}

const communicationColumns = (item: CourtCommunication) => ({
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

async function insertCommunication(
	ctx: RequestContext,
	tx: Transaction,
	origin: Origin,
	item: CourtCommunication,
	noticeId: string,
) {
	await tx.insert(noticeCommunications).values({
		...communicationColumns(item),
		tenantId: ctx.tenantId,
		noticeId,
		source: origin,
		externalId: item.externalId,
	});
}

/** O tribunal mudou ou cancelou uma comunicação já gravada. */
async function changeCommunication(
	ctx: RequestContext,
	uow: UnitOfWork,
	origin: Origin,
	entry: PreparedCommunication,
	known: typeof noticeCommunications.$inferSelect,
	now: Date,
): Promise<"added" | "changed"> {
	const { tx } = uow;
	const { item } = entry;
	const rectified = known.rawHash !== item.rawHash;
	const siblings = await tx
		.select({ id: noticeCommunications.id })
		.from(noticeCommunications)
		.where(eq(noticeCommunications.noticeId, known.noticeId))
		.limit(2);
	if (rectified && siblings.length > 1) {
		// Deixou de ser cópia das outras: vira publicação própria, com aviso próprio.
		const noticeId = await insertNotice(ctx, uow, origin, entry, now);
		await tx
			.update(noticeCommunications)
			.set({ ...communicationColumns(item), noticeId })
			.where(eq(noticeCommunications.id, known.id));
		await refreshStatus(ctx, uow, known.noticeId, null, now);
		return "added";
	}
	await tx
		.update(noticeCommunications)
		.set(communicationColumns(item))
		.where(eq(noticeCommunications.id, known.id));
	if (rectified) await rectify(ctx, tx, known.noticeId, entry);
	await refreshStatus(ctx, uow, known.noticeId, item.cancelReason, now);
	return "changed";
}

async function rectify(
	ctx: RequestContext,
	tx: Transaction,
	noticeId: string,
	entry: PreparedCommunication,
) {
	const [before] = await tx
		.select()
		.from(notices)
		.where(eq(notices.id, noticeId));
	if (!before) throw new Error("communication without notice");
	const sameProceeding = before.cnjNumber === entry.item.cnjNumber;
	// Consulta de processo que falhou não apaga um vínculo que continua valendo.
	const keepLink = before.linkedBy || (sameProceeding && !entry.proceeding);
	await tx
		.update(notices)
		.set({
			...contentColumns(entry),
			...(keepLink
				? {}
				: {
						proceedingId: entry.proceeding?.id ?? null,
						caseId: entry.proceeding?.caseId ?? null,
					}),
		})
		.where(eq(notices.id, noticeId));
	await recordCourtChange(ctx, tx, noticeId, "rectified", null, {
		availableOn: before.availableOn,
		publishedOn: before.publishedOn,
		kind: before.kind,
		cnjNumber: before.cnjNumber,
		text: before.text,
	});
}

/** Só fica cancelada quando todas as cópias foram canceladas. */
async function refreshStatus(
	ctx: RequestContext,
	uow: UnitOfWork,
	noticeId: string,
	reason: string | null,
	now: Date,
) {
	const { tx } = uow;
	const active = await tx
		.select({ id: noticeCommunications.id })
		.from(noticeCommunications)
		.where(
			and(
				eq(noticeCommunications.noticeId, noticeId),
				eq(noticeCommunications.cancelled, false),
			),
		)
		.limit(1);
	const status = active.length > 0 ? "active" : "cancelled";
	const [changed] = await tx
		.update(notices)
		.set({ status })
		.where(and(eq(notices.id, noticeId), sql`${notices.status} <> ${status}`))
		.returning();
	if (!changed) return;
	await recordCourtChange(
		ctx,
		tx,
		noticeId,
		status === "active" ? "reactivated" : "cancelled",
		reason,
		null,
	);
	if (status === "active" && !changed.announcedAt) {
		await announce(uow, changed, now);
	}
}

/** Volta para "não tratada": quem tratou leu outra coisa. É o lado seguro, e só o tribunal provoca isso. */
async function recordCourtChange(
	ctx: RequestContext,
	tx: Transaction,
	noticeId: string,
	action: (typeof noticeAction)[number],
	note: string | null,
	previous: PreviousContent | null,
) {
	await tx
		.update(notices)
		.set({
			version: sql`${notices.version} + 1`,
			handledAt: null,
			handledBy: null,
			handledNote: null,
		})
		.where(eq(notices.id, noticeId));
	await tx.insert(noticeHistory).values({
		tenantId: ctx.tenantId,
		noticeId,
		action,
		note,
		previous,
	});
}
