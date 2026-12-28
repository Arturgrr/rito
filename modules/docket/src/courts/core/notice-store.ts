import {
	type CasesApi,
	type DeadlinesApi,
	noticeChanged,
	noticeLinked,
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
import {
	and,
	desc,
	eq,
	gte,
	inArray,
	isNull,
	lt,
	lte,
	ne,
	or,
	sql,
} from "drizzle-orm";
import {
	type noticeAction,
	noticeCommunications,
	noticeHistory,
	notices,
	type PreviousContent,
} from "../../database/schema/index.ts";
import type { Clock } from "./clock.ts";
import type { CourtSecrecy } from "./court-secrecy.ts";
import type { CourtCommunication } from "./djen-client.ts";
import type { Cursor } from "./sync-status.ts";

export type NoticeRow = typeof notices.$inferSelect;
type Origin = NoticeRow["origin"];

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

const SECRET_COPY =
	"chegou outra cópia desta publicação, com sinal de segredo de justiça.";
const COPY_RECEIVED =
	"chegou outra cópia desta publicação depois de ela ter sido tratada, talvez para outra parte.";

export type NoticeStore = ReturnType<typeof createNoticeStore>;

export function createNoticeStore(input: {
	db: ModuleDb;
	cases: CasesApi;
	deadlines: DeadlinesApi;
	secrecy: CourtSecrecy;
	clock: Clock;
	logger: Logger;
}) {
	const { db, cases, deadlines, secrecy, clock, logger } = input;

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
		/**
		 * Consulta os outros módulos ANTES da transação de gravação. O processo em segredo é fechado já aqui,
		 * para a publicação nunca ficar visível a agente entre a gravação e o fechamento.
		 */
		async prepare(
			ctx: RequestContext,
			items: readonly CourtCommunication[],
			doubtful: ReadonlySet<string> = new Set(),
		): Promise<PreparedCommunication[]> {
			const dates = new Map<
				string,
				Awaited<ReturnType<typeof publicationDate>>
			>();
			const proceedings = new Map<string, ProceedingSummary | null>();
			const sealed = new Map<string, boolean>();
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
				const proceeding = cnjNumber
					? (proceedings.get(cnjNumber) ?? null)
					: null;
				if (item.secret && proceeding && !sealed.has(proceeding.id)) {
					sealed.set(proceeding.id, await secrecy.tryClose(ctx, proceeding));
				}
				prepared.push({
					item,
					...date,
					proceeding,
					ownershipDoubtful: doubtful.has(item.externalId),
					sealReported:
						item.secret &&
						proceeding !== null &&
						sealed.get(proceeding.id) === true,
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
			// Lidas depois da trava: outra consulta pode ter gravado enquanto esta preparava.
			const rows = await uow.tx
				.select()
				.from(noticeCommunications)
				.where(
					and(
						eq(noticeCommunications.source, origin),
						inArray(
							noticeCommunications.externalId,
							prepared.map(({ item }) => item.externalId),
						),
					),
				);
			const known = new Map(rows.map((row) => [row.externalId, row]));
			let added = 0;
			for (const entry of prepared) {
				const outcome = await saveOne(
					ctx,
					uow,
					origin,
					entry,
					known.get(entry.item.externalId),
					clock.now(),
				);
				if (outcome === "added") added += 1;
			}
			return added;
		},

		/** Quais destas comunicações do DJEN já estão gravadas. */
		async knownKeys(
			ctx: RequestContext,
			externalIds: readonly string[],
		): Promise<Set<string>> {
			if (externalIds.length === 0) return new Set();
			const rows = await db.run(ctx, ({ tx }) =>
				tx
					.select({ key: noticeCommunications.externalId })
					.from(noticeCommunications)
					.where(
						and(
							eq(noticeCommunications.source, "djen"),
							inArray(noticeCommunications.externalId, [...externalIds]),
						),
					),
			);
			return new Set(rows.map(({ key }) => key));
		},

		/** Uma consulta trouxe estas com certeza de que são do escritório, mesmo que outra tenha duvidado. */
		async confirmOwnership(
			{ tx }: UnitOfWork,
			externalIds: readonly string[],
		): Promise<void> {
			if (externalIds.length === 0) return;
			const confirmed = tx
				.select({ id: noticeCommunications.noticeId })
				.from(noticeCommunications)
				.where(
					and(
						eq(noticeCommunications.source, "djen"),
						inArray(noticeCommunications.externalId, [...externalIds]),
					),
				);
			await tx
				.update(notices)
				.set({ ownershipDoubtful: false })
				.where(
					and(
						eq(notices.ownershipDoubtful, true),
						inArray(notices.id, confirmed),
					),
				);
		},

		/** Anota que a própria consulta deste alvo trouxe estas comunicações. */
		async markFound(
			{ tx }: UnitOfWork,
			cursorId: string,
			externalIds: readonly string[],
		): Promise<void> {
			if (externalIds.length === 0) return;
			await tx
				.update(noticeCommunications)
				.set({
					foundBy: sql`array_append(${noticeCommunications.foundBy}, ${cursorId}::uuid)`,
				})
				.where(
					and(
						eq(noticeCommunications.source, "djen"),
						inArray(noticeCommunications.externalId, [...externalIds]),
						sql`not ${cursorId}::uuid = any(${noticeCommunications.foundBy})`,
					),
				);
		},

		/**
		 * As publicações ativas do DJEN que uma consulta deste alvo e período deveria trazer: as deste processo ou,
		 * na OAB, só as que a própria consulta já trouxe. Pelo número gravado não dá para saber: há registro sem
		 * estado ou com a sigla junto, que a busca do DJEN não acha.
		 */
		async knownActive(
			ctx: RequestContext,
			cursor: Pick<Cursor, "id" | "targetKind" | "targetKey">,
			window: { from: CivilDate; to: CivilDate },
		) {
			return db.run(ctx, ({ tx }) =>
				tx
					.select({
						key: noticeCommunications.externalId,
						courtCode: notices.courtCode,
						cnjNumber: notices.cnjNumber,
						availableOn: notices.availableOn,
						court: notices.court,
					})
					.from(noticeCommunications)
					.innerJoin(notices, eq(notices.id, noticeCommunications.noticeId))
					.where(
						and(
							eq(noticeCommunications.source, "djen"),
							eq(noticeCommunications.cancelled, false),
							gte(notices.availableOn, window.from),
							lte(notices.availableOn, window.to),
							cursor.targetKind === "proceeding"
								? eq(notices.cnjNumber, cursor.targetKey)
								: sql`${cursor.id}::uuid = any(${noticeCommunications.foundBy})`,
						),
					),
			);
		},

		/**
		 * Liga as publicações ao processo, inclusive quando ele muda de caso. Vínculo escolhido por pessoa
		 * fica, a não ser que seja com este mesmo processo: aí segue o caso dele.
		 */
		async linkByCnj(
			ctx: RequestContext,
			uow: UnitOfWork,
			proceeding: { id: string; caseId: string; cnjNumber: string },
		): Promise<void> {
			const link = { proceedingId: proceeding.id, caseId: proceeding.caseId };
			const linked = await uow.tx
				.update(notices)
				.set({
					...link,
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
			for (const row of linked) await recordLink(ctx, uow, row, null);
		},
	};
}

/** Histórico e aviso de que a publicação mudou de caso. `userId` nulo: foi o Rito, sozinho. */
export async function recordLink(
	ctx: RequestContext,
	uow: UnitOfWork,
	row: NoticeRow,
	userId: string | null,
) {
	await uow.tx.insert(noticeHistory).values({
		tenantId: ctx.tenantId,
		noticeId: row.id,
		action: row.caseId ? "linked" : "unlinked",
		userId,
	});
	await uow.publish(noticeLinked, linkData(row));
}

const linkData = (row: NoticeRow) => ({
	noticeId: row.id,
	caseId: row.caseId,
	proceedingId: row.proceedingId,
	// Processo escolhido por pessoa e que mudou de caso: a escolha continua valendo.
	chosenByPerson: row.linkedBy !== null,
	secret: row.secret,
});

/** Uma gravação por vez no escritório: a mesma comunicação pode chegar por duas consultas simultâneas. */
async function lockNotices(tx: Transaction, ctx: RequestContext) {
	await tx.execute(
		sql`select pg_advisory_xact_lock(hashtextextended(${`docket.notices:${ctx.tenantId}`}, 0))`,
	);
}

async function saveOne(
	ctx: RequestContext,
	uow: UnitOfWork,
	origin: Origin,
	entry: PreparedCommunication,
	known: typeof noticeCommunications.$inferSelect | undefined,
	now: Date,
): Promise<"added" | "merged" | "changed" | "unchanged"> {
	const { tx } = uow;
	const { item } = entry;
	if (known) {
		if (known.rawHash === item.rawHash && known.cancelled === item.cancelled) {
			return "unchanged";
		}
		return changeCommunication(ctx, uow, origin, entry, known, now);
	}
	const copyOf = await findCopy(tx, item);
	if (copyOf) {
		await insertCommunication(ctx, tx, origin, item, copyOf);
		await receiveCopy(ctx, uow, copyOf, item.secret);
		return "merged";
	}
	const noticeId = await insertNotice(ctx, uow, origin, entry, now);
	await insertCommunication(ctx, tx, origin, item, noticeId);
	return "added";
}

/** Avisa os outros módulos do que uma cópia muda na publicação que já existia. */
async function receiveCopy(
	ctx: RequestContext,
	uow: UnitOfWork,
	noticeId: string,
	secret: boolean,
) {
	const { tx } = uow;
	const load = async () => {
		const [row] = await tx
			.select()
			.from(notices)
			.where(eq(notices.id, noticeId));
		if (!row) throw new Error("copy without notice");
		return row;
	};
	const before = await load();
	const becameSecret = secret && !before.secret;
	if (becameSecret) {
		// Só esta cópia trouxe o segredo; vale para a publicação inteira.
		await tx
			.update(notices)
			.set({ secret: true, sealReportedAt: null })
			.where(eq(notices.id, noticeId));
	}
	// Quem tratou não viu esta: pode ser outra parte intimada, com outro prazo. O aviso da original já se
	// encerrou; só o evento abaixo levanta outro.
	if (before.handledAt) {
		await recordCourtChange(ctx, tx, noticeId, "copy_received", null, null);
	}
	if (!becameSecret && !before.handledAt) return;
	await uow.publish(noticeChanged, {
		...eventData(await load()),
		change: "rectified",
		reason: becameSecret ? SECRET_COPY : COPY_RECEIVED,
	});
}

/**
 * Cópia: o mesmo ato, no mesmo dia, com texto, órgão, documento e link iguais (uma por parte
 * intimada). Texto genérico ("Vista às partes") com qualquer diferença nisso é outro ato, e link vazio é
 * diferente de link preenchido. Texto igual em outro dia é republicação e vira publicação nova.
 * Sem número de processo não dá para afirmar nada.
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
				sql`(${notices.documentType}, ${notices.court}, ${notices.link}) is not distinct from (${item.documentType}::text, ${item.court}::text, ${item.link}::text)`,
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
			ownershipDoubtful: entry.ownershipDoubtful,
			proceedingId: entry.proceeding?.id ?? null,
			caseId: entry.proceeding?.caseId ?? null,
			sealReportedAt: entry.sealReported ? now : null,
			announcedAt: entry.item.cancelled ? null : now,
			republicationOf: await findRepublished(uow.tx, entry.item),
		})
		.returning();
	if (!row) throw new Error("notice insert returned nothing");
	// A que chega já cancelada só é anunciada se o tribunal a reativar.
	if (row.announcedAt) await uow.publish(noticeReceived, eventData(row));
	return row.id;
}

const eventData = (row: NoticeRow) => ({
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
		await settle(
			ctx,
			uow,
			known.noticeId,
			{ rectified: false, wasHandled: false, reason: null },
			now,
		);
		return "added";
	}
	await tx
		.update(noticeCommunications)
		.set(communicationColumns(item))
		.where(eq(noticeCommunications.id, known.id));
	const wasHandled =
		rectified && (await rectify(ctx, uow, known.noticeId, entry));
	await settle(
		ctx,
		uow,
		known.noticeId,
		{ rectified, wasHandled, reason: item.cancelReason },
		now,
	);
	return "changed";
}

/** Devolve se ela estava tratada: neste caso voltou para "não tratada" e alguém precisa saber. */
async function rectify(
	ctx: RequestContext,
	uow: UnitOfWork,
	noticeId: string,
	entry: PreparedCommunication,
): Promise<boolean> {
	const { tx } = uow;
	const [before] = await tx
		.select()
		.from(notices)
		.where(eq(notices.id, noticeId));
	if (!before) throw new Error("communication without notice");
	const sameProceeding = before.cnjNumber === entry.item.cnjNumber;
	// Consulta de processo que falhou não apaga um vínculo que continua valendo. Já o vínculo que a pessoa fez
	// valia para o número antigo: com outro número, segue o número novo ou fica sem caso, para ela rever.
	const keepLink = sameProceeding && (before.linkedBy || !entry.proceeding);
	const link = {
		proceedingId: keepLink
			? before.proceedingId
			: (entry.proceeding?.id ?? null),
		caseId: keepLink ? before.caseId : (entry.proceeding?.caseId ?? null),
	};
	const [after] = await tx
		.update(notices)
		.set({
			...contentColumns(entry),
			// O segredo pode ser novidade desta versão: `reportPending` confere.
			sealReportedAt: null,
			...link,
			linkedBy: keepLink ? before.linkedBy : null,
		})
		.where(eq(notices.id, noticeId))
		.returning();
	if (!after) throw new Error("communication without notice");
	await recordCourtChange(ctx, tx, noticeId, "rectified", null, {
		availableOn: before.availableOn,
		publishedOn: before.publishedOn,
		kind: before.kind,
		cnjNumber: before.cnjNumber,
		text: before.text,
	});
	if (
		link.caseId !== before.caseId ||
		link.proceedingId !== before.proceedingId
	) {
		await recordLink(ctx, uow, after, null);
	} else if (before.linkedBy && !after.linkedBy) {
		// O caso é o mesmo (ou continua sem caso), mas a escolha da pessoa deixou de valer.
		await uow.publish(noticeLinked, linkData(after));
	}
	return before.handledAt !== null;
}

/**
 * Acerta a situação depois de uma mudança e avisa os outros módulos. Só fica cancelada quando todas as cópias
 * foram canceladas. Retificada e cancelada de uma vez sai num aviso só, o da situação, já com os dados novos.
 */
async function settle(
	ctx: RequestContext,
	uow: UnitOfWork,
	noticeId: string,
	change: { rectified: boolean; wasHandled: boolean; reason: string | null },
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
	const [moved] = await tx
		.update(notices)
		.set({ status })
		.where(and(eq(notices.id, noticeId), ne(notices.status, status)))
		.returning({ id: notices.id });
	if (!moved && !change.rectified) return;
	const action = status === "active" ? "reactivated" : "cancelled";
	if (moved) {
		await recordCourtChange(ctx, tx, noticeId, action, change.reason, null);
	}
	const [row] = await tx.select().from(notices).where(eq(notices.id, noticeId));
	if (!row) throw new Error("communication without notice");
	if (row.announcedAt) {
		await uow.publish(noticeChanged, {
			...eventData(row),
			change: moved ? action : "rectified",
			reason: moved ? change.reason : null,
		});
	} else if (row.status === "active") {
		await tx
			.update(notices)
			.set({ announcedAt: now })
			.where(eq(notices.id, noticeId));
		await uow.publish(noticeReceived, eventData(row));
	} else if (change.wasHandled) {
		// Chegou já cancelada, sem aviso, e alguém a tratou. O texto mudou e ela segue cancelada.
		await tx
			.update(notices)
			.set({ announcedAt: now })
			.where(eq(notices.id, noticeId));
		await uow.publish(noticeChanged, {
			...eventData(row),
			change: "cancelled",
			reason: change.reason,
		});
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
