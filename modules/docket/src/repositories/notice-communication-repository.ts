import type { Transaction } from "@rito/db";
import type { CivilDate } from "@rito/module-kit";
import { and, asc, eq, gte, inArray, lte, sql } from "drizzle-orm";
import { noticeCommunications, notices } from "../database/schema/index.ts";

export type NoticeCommunicationRecord =
	typeof noticeCommunications.$inferSelect;
export type NewNoticeCommunication = typeof noticeCommunications.$inferInsert;
type Source = NoticeCommunicationRecord["source"];

/** Cada comunicação do tribunal, pelo identificador dele. */
export class NoticeCommunicationRepository {
	readonly #tx: Transaction;

	constructor(tx: Transaction) {
		this.#tx = tx;
	}

	findByExternalIds(
		source: Source,
		externalIds: readonly string[],
	): Promise<NoticeCommunicationRecord[]> {
		return this.#tx
			.select()
			.from(noticeCommunications)
			.where(identified(source, externalIds));
	}

	/** O bastante para saber se a comunicação já está gravada e se mudou. */
	listVersions(source: Source, externalIds: readonly string[]) {
		return this.#tx
			.select({
				externalId: noticeCommunications.externalId,
				rawHash: noticeCommunications.rawHash,
				cancelled: noticeCommunications.cancelled,
			})
			.from(noticeCommunications)
			.where(identified(source, externalIds));
	}

	async findNoticeId(
		source: Source,
		externalId: string,
	): Promise<string | undefined> {
		const [row] = await this.#tx
			.select({ id: noticeCommunications.noticeId })
			.from(noticeCommunications)
			.where(identified(source, [externalId]));
		return row?.id;
	}

	listByNotice(noticeId: string): Promise<NoticeCommunicationRecord[]> {
		return this.#tx
			.select()
			.from(noticeCommunications)
			.where(eq(noticeCommunications.noticeId, noticeId))
			.orderBy(asc(noticeCommunications.id));
	}

	/** A publicação junta mais de uma comunicação. */
	async hasCopies(noticeId: string): Promise<boolean> {
		const rows = await this.#tx
			.select({ id: noticeCommunications.id })
			.from(noticeCommunications)
			.where(eq(noticeCommunications.noticeId, noticeId))
			.limit(2);
		return rows.length > 1;
	}

	async hasActive(noticeId: string): Promise<boolean> {
		const rows = await this.#tx
			.select({ id: noticeCommunications.id })
			.from(noticeCommunications)
			.where(
				and(
					eq(noticeCommunications.noticeId, noticeId),
					eq(noticeCommunications.cancelled, false),
				),
			)
			.limit(1);
		return rows.length > 0;
	}

	async create(values: NewNoticeCommunication): Promise<void> {
		await this.#tx.insert(noticeCommunications).values(values);
	}

	async update(
		id: string,
		changes: Partial<Omit<NewNoticeCommunication, "id" | "tenantId">>,
	): Promise<void> {
		await this.#tx
			.update(noticeCommunications)
			.set(changes)
			.where(eq(noticeCommunications.id, id));
	}

	/** Anota que a própria consulta deste alvo trouxe estas comunicações do DJEN. */
	async markFound(
		cursorId: string,
		externalIds: readonly string[],
	): Promise<void> {
		if (externalIds.length === 0) return;
		await this.#tx
			.update(noticeCommunications)
			.set({
				foundBy: sql`array_append(${noticeCommunications.foundBy}, ${cursorId}::uuid)`,
			})
			.where(
				and(
					identified("djen", externalIds),
					sql`not ${cursorId}::uuid = any(${noticeCommunications.foundBy})`,
				),
			);
	}

	/**
	 * As publicações ativas do DJEN que uma consulta deste alvo e período deveria trazer: as deste processo ou,
	 * na OAB, só as que a própria consulta já trouxe. Pelo número gravado não dá para saber: há registro sem
	 * estado ou com a sigla junto, que a busca do DJEN não acha.
	 */
	listActiveOfTarget(
		target: { id: string; targetKind: "oab" | "proceeding"; targetKey: string },
		window: { from: CivilDate; to: CivilDate },
	) {
		return this.#tx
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
					target.targetKind === "proceeding"
						? eq(notices.cnjNumber, target.targetKey)
						: sql`${target.id}::uuid = any(${noticeCommunications.foundBy})`,
				),
			);
	}
}

const identified = (source: Source, externalIds: readonly string[]) =>
	and(
		eq(noticeCommunications.source, source),
		inArray(noticeCommunications.externalId, [...externalIds]),
	);
