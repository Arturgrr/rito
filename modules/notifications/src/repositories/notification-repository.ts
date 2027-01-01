import type { Transaction } from "@rito/db";
import type { CivilDate } from "@rito/module-kit";
import {
	and,
	desc,
	eq,
	inArray,
	isNull,
	like,
	lt,
	lte,
	ne,
	notLike,
	or,
	type SQL,
	sql,
} from "drizzle-orm";
import {
	ALERT_CATEGORIES,
	type AlertCategory,
	notifications,
	type SUBJECT_TYPES,
} from "../database/schema/index.ts";
import { DeliveryRepository } from "./delivery-repository.ts";

export { ALERT_CATEGORIES, type AlertCategory };
export type NotificationRecord = typeof notifications.$inferSelect;
export type NewNotification = typeof notifications.$inferInsert;
export type NotificationTexts = Partial<
	Pick<NewNotification, "title" | "body" | "outsideText" | "path">
>;

/** Aquilo de que o aviso fala: um prazo, uma publicação, um compromisso. */
export interface AlertSubject {
	type: (typeof SUBJECT_TYPES)[number];
	id: string;
}

export interface SettleOptions {
	/** Menos o aviso com esta chave. */
	exceptKey?: string;
	/** Só os avisos destas etapas, que são o fim da chave. */
	stages?: readonly ("proposed" | "overdue")[];
	/** Só os que falam de outra situação, ou de nenhuma. */
	exceptState?: string;
	/** Só os que falam de um fato até este instante. */
	stateUntil?: string;
}

const SETTLED = "%:settled:%";
const isUnsettled = notLike(notifications.dedupeKey, SETTLED);

const about = (subject: AlertSubject) =>
	and(
		eq(notifications.subjectType, subject.type),
		eq(notifications.subjectId, subject.id),
	);

/** Só o que é da pessoa e aparece na tela. */
const shownTo = (userId: string) =>
	and(eq(notifications.userId, userId), eq(notifications.inApp, true));

const endsWith = (stage: string) => like(notifications.dedupeKey, `%:${stage}`);

const isOutdated = (subject: AlertSubject, state: string) =>
	and(
		about(subject),
		sql`${notifications.subjectState} is distinct from ${state}`,
	);

const openOldNotices = and(
	eq(notifications.subjectType, "old_notices"),
	isUnsettled,
	isNull(notifications.readAt),
);

export class NotificationRepository {
	readonly #tx: Transaction;

	constructor(tx: Transaction) {
		this.#tx = tx;
	}

	async listForUser(
		userId: string,
		filter: { unreadOnly: boolean },
		page: { page: number; pageSize: number },
	): Promise<{ rows: NotificationRecord[]; total: number }> {
		const where = and(
			shownTo(userId),
			filter.unreadOnly ? isNull(notifications.readAt) : undefined,
		);
		const rows = await this.#tx
			.select()
			.from(notifications)
			.where(where)
			.orderBy(desc(notifications.id))
			.limit(page.pageSize)
			.offset((page.page - 1) * page.pageSize);
		return { rows, total: await this.#tx.$count(notifications, where) };
	}

	async countUnread(userId: string, category?: AlertCategory): Promise<number> {
		return this.#tx.$count(
			notifications,
			and(
				shownTo(userId),
				isNull(notifications.readAt),
				category ? eq(notifications.category, category) : undefined,
			),
		);
	}

	async findReadState(
		userId: string,
		id: string,
	): Promise<Pick<NotificationRecord, "readAt"> | undefined> {
		const [row] = await this.#tx
			.select({ readAt: notifications.readAt })
			.from(notifications)
			.where(and(shownTo(userId), eq(notifications.id, id)));
		return row;
	}

	async markRead(userId: string, id: string, at: Date): Promise<void> {
		await this.#tx
			.update(notifications)
			.set({ readAt: at })
			.where(and(shownTo(userId), eq(notifications.id, id)));
	}

	async markReadUntil(
		userId: string,
		lastSeenId: string,
		at: Date,
	): Promise<void> {
		await this.#tx
			.update(notifications)
			.set({ readAt: at })
			.where(
				and(
					shownTo(userId),
					isNull(notifications.readAt),
					lte(notifications.id, lastSeenId),
				),
			);
	}

	/** Os outros avisos do mesmo assunto, de todas as pessoas. */
	async markOthersRead(
		subject: AlertSubject,
		exceptKey: string,
		at: Date,
	): Promise<void> {
		await this.#tx
			.update(notifications)
			.set({ readAt: at })
			.where(
				and(
					about(subject),
					ne(notifications.dedupeKey, exceptKey),
					isNull(notifications.readAt),
				),
			);
	}

	async findByIds(ids: readonly string[]): Promise<NotificationRecord[]> {
		return this.#tx
			.select()
			.from(notifications)
			.where(inArray(notifications.id, [...ids]));
	}

	/** Pula o que a pessoa já tem com a mesma chave. Devolve só o que gravou agora. */
	async createMissing(
		alerts: NewNotification[],
	): Promise<
		Pick<NotificationRecord, "id" | "userId" | "category" | "dedupeKey">[]
	> {
		return this.#tx
			.insert(notifications)
			.values(alerts)
			.onConflictDoNothing()
			.returning({
				id: notifications.id,
				userId: notifications.userId,
				category: notifications.category,
				dedupeKey: notifications.dedupeKey,
			});
	}

	async update(
		id: string,
		patch: NotificationTexts & Pick<NewNotification, "subjectState">,
	): Promise<void> {
		await this.#tx
			.update(notifications)
			.set(patch)
			.where(eq(notifications.id, id));
	}

	/** Também muda os já encerrados, que continuam no histórico. */
	async updateTexts(
		subject: AlertSubject,
		texts: NotificationTexts,
		only: { key?: string } = {},
	): Promise<void> {
		await this.#tx
			.update(notifications)
			.set(texts)
			.where(
				and(
					about(subject),
					only.key === undefined
						? undefined
						: eq(notifications.dedupeKey, only.key),
				),
			);
	}

	/** Troca o texto de quem fala de outra situação que não `state`, inclusive no histórico. */
	async rewriteOutdated(
		subject: AlertSubject,
		state: string,
		texts: NotificationTexts,
	): Promise<void> {
		await this.#tx
			.update(notifications)
			// Sem data própria: se ela mudar de novo, este texto também é atualizado.
			.set({ ...texts, subjectState: null })
			.where(isOutdated(subject, state));
	}

	async listUnsettled(
		subject: AlertSubject,
	): Promise<{ id: string; state: string | null }[]> {
		return this.#tx
			.select({ id: notifications.id, state: notifications.subjectState })
			.from(notifications)
			.where(and(about(subject), isUnsettled));
	}

	/** Avisos de prazo que falam de uma data antes de `before`. */
	async listUnsettledDeadlines(
		before: CivilDate,
	): Promise<{ id: string; deadlineId: string; state: string | null }[]> {
		return this.#tx
			.select({
				id: notifications.id,
				deadlineId: notifications.subjectId,
				state: notifications.subjectState,
			})
			.from(notifications)
			.where(
				and(
					eq(notifications.subjectType, "deadline"),
					isUnsettled,
					lt(notifications.subjectState, before),
				),
			);
	}

	/** Avisos ainda abertos de compromisso que um agente propôs. */
	async listProposedAppointments(): Promise<
		{ id: string; appointmentId: string; startsAt: string | null }[]
	> {
		return this.#tx
			.select({
				id: notifications.id,
				appointmentId: notifications.subjectId,
				startsAt: notifications.subjectState,
			})
			.from(notifications)
			.where(
				and(eq(notifications.subjectType, "appointment"), endsWith("proposed")),
			);
	}

	/** Avisos agrupados de publicação antiga que a pessoa ainda não leu. */
	async listOpenOldNotices(): Promise<
		{ id: string; userId: string; since: string; dedupeKey: string }[]
	> {
		return this.#tx
			.select({
				id: notifications.id,
				userId: notifications.userId,
				since: notifications.subjectId,
				dedupeKey: notifications.dedupeKey,
			})
			.from(notifications)
			.where(openOldNotices);
	}

	/** A primeira chegada que cada aviso agrupado conta, sem repetir. */
	async listOpenOldNoticeStarts(): Promise<string[]> {
		const rows = await this.#tx
			.selectDistinct({ since: notifications.subjectId })
			.from(notifications)
			.where(openOldNotices);
		return rows.map(({ since }) => since);
	}

	async updateOpenOldNotices(
		since: string,
		texts: NotificationTexts,
	): Promise<void> {
		await this.#tx
			.update(notifications)
			.set(texts)
			.where(and(openOldNotices, eq(notifications.subjectId, since)));
	}

	/** Quem já recebeu algum aviso com esse começo de chave. */
	async findUsersWithKey(prefix: string): Promise<Set<string>> {
		const rows = await this.#tx
			.selectDistinct({ userId: notifications.userId })
			.from(notifications)
			.where(like(notifications.dedupeKey, `${prefix}%`));
		return new Set(rows.map(({ userId }) => userId));
	}

	async settle(ids: readonly string[]): Promise<void> {
		await this.#settle(inArray(notifications.id, [...ids]));
	}

	async settleAbout(
		subject: AlertSubject,
		{ exceptKey, stages, exceptState, stateUntil }: SettleOptions = {},
	): Promise<void> {
		await this.#settle(
			and(
				exceptState === undefined
					? about(subject)
					: isOutdated(subject, exceptState),
				exceptKey === undefined
					? undefined
					: ne(notifications.dedupeKey, exceptKey),
				stages && or(...stages.map(endsWith)),
				stateUntil === undefined
					? undefined
					: lte(notifications.subjectState, stateUntil),
			),
		);
	}

	/** Encerra o pedido de decisão e, com `currentStart`, o que fala de outro horário. */
	async settleDecidedAppointment(
		id: string,
		currentStart: string | null,
	): Promise<void> {
		await this.#settle(
			and(
				about({ type: "appointment", id }),
				or(
					endsWith("proposed"),
					currentStart === null
						? undefined
						: ne(notifications.subjectState, currentStart),
				),
			),
		);
	}

	async settleOpenOldNotices(since: string): Promise<void> {
		await this.#settle(and(openOldNotices, eq(notifications.subjectId, since)));
	}

	/**
	 * O assunto se resolveu ou mudou: tira da lista de não lidos e desiste do que ainda não saiu. Também libera
	 * a chave: prazo dispensado e reaberto no mesmo dia precisa avisar de novo.
	 */
	async #settle(which: SQL | undefined): Promise<void> {
		const settled = await this.#tx
			.update(notifications)
			.set({
				readAt: sql`coalesce(${notifications.readAt}, now())`,
				dedupeKey: sql`${notifications.dedupeKey} || ':settled:' || ${notifications.id}`,
			})
			.where(and(isUnsettled, which))
			.returning({ id: notifications.id });
		if (settled.length === 0) return;
		await new DeliveryRepository(this.#tx).cancelWaiting(
			settled.map(({ id }) => id),
		);
	}
}
