import type { Transaction } from "@rito/db";
import type { RequestContext } from "@rito/module-kit";
import { and, asc, eq, type SQL } from "drizzle-orm";
import { cases, proceedings } from "../database/schema/index.ts";
import { visibleTo } from "./case-repository.ts";

export type ProceedingRecord = typeof proceedings.$inferSelect;
export type NewProceeding = typeof proceedings.$inferInsert;

/** As buscas só mostram processo de caso que `viewer` pode ver. */
export class ProceedingRepository {
	readonly #tx: Transaction;
	readonly #viewer: RequestContext;

	constructor(tx: Transaction, viewer: RequestContext) {
		this.#tx = tx;
		this.#viewer = viewer;
	}

	async findById(id: string): Promise<ProceedingRecord | undefined> {
		const [row] = await this.#load(eq(proceedings.id, id));
		return row;
	}

	/** `cnjNumber` com 20 dígitos, sem pontuação. */
	async findByCnj(cnjNumber: string): Promise<ProceedingRecord | undefined> {
		const [row] = await this.#load(eq(proceedings.cnjNumber, cnjNumber));
		return row;
	}

	async findMonitored(): Promise<ProceedingRecord[]> {
		return this.#load(eq(proceedings.monitored, true));
	}

	/**
	 * Trava o processo. Quem também precisa do caso trava o processo primeiro: assim ele não muda de caso
	 * no meio da operação.
	 */
	async lock(
		id: string,
		strength: "no key update" | "update" = "no key update",
	): Promise<ProceedingRecord | undefined> {
		const [row] = await this.#tx
			.select()
			.from(proceedings)
			.where(eq(proceedings.id, id))
			.for(strength);
		return row;
	}

	/** Devolve `undefined` se o número já está cadastrado no escritório. */
	async create(data: NewProceeding): Promise<ProceedingRecord | undefined> {
		const [row] = await this.#tx
			.insert(proceedings)
			.values(data)
			.onConflictDoNothing()
			.returning();
		return row;
	}

	async update(
		id: string,
		patch: Partial<NewProceeding>,
	): Promise<ProceedingRecord | undefined> {
		const [row] = await this.#tx
			.update(proceedings)
			.set(patch)
			.where(eq(proceedings.id, id))
			.returning();
		return row;
	}

	async remove(id: string): Promise<void> {
		await this.#tx.delete(proceedings).where(eq(proceedings.id, id));
	}

	async #load(where: SQL): Promise<ProceedingRecord[]> {
		const rows = await this.#tx
			.select({ proceeding: proceedings })
			.from(proceedings)
			.innerJoin(cases, eq(cases.id, proceedings.caseId))
			.where(and(where, visibleTo(this.#viewer)))
			.orderBy(asc(proceedings.id));
		return rows.map((row) => row.proceeding);
	}
}
