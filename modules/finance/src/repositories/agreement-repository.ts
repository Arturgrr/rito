import type { Transaction } from "@rito/db";
import type { CivilDate } from "@rito/module-kit";
import { and, count, desc, eq, sql } from "drizzle-orm";
import { agreements, installments } from "../database/schema/index.ts";
import { sumCents } from "../database/sum-cents.ts";
import { balance, isOpen, isOverdue } from "./installment-repository.ts";
import { type CaseVisibility, visibleCase } from "./linked-case-repository.ts";

export { feeKinds } from "../database/schema/index.ts";

export type AgreementRecord = typeof agreements.$inferSelect;
export type NewAgreement = typeof agreements.$inferInsert;

export interface AgreementFilter {
	clientId?: string | undefined;
	caseId?: string | undefined;
	status?: AgreementRecord["status"] | undefined;
}

export interface AgreementTotals {
	paidCents: number;
	openCents: number;
	overdueCents: number;
}

export class AgreementRepository {
	readonly #tx: Transaction;

	constructor(tx: Transaction) {
		this.#tx = tx;
	}

	async findById(
		id: string,
		options: { lock?: boolean } = {},
	): Promise<AgreementRecord | undefined> {
		const query = this.#tx
			.select()
			.from(agreements)
			.where(eq(agreements.id, id));
		const [row] = await (options.lock ? query.for("update") : query);
		return row;
	}

	/** Os totais somam as parcelas já criadas de cada contrato. */
	async list(
		filter: AgreementFilter,
		today: CivilDate,
		visibility: CaseVisibility,
		page: { page: number; pageSize: number },
	): Promise<{
		rows: ({ agreement: AgreementRecord } & AgreementTotals)[];
		total: number;
	}> {
		const where = and(
			filter.clientId ? eq(agreements.clientId, filter.clientId) : undefined,
			filter.caseId ? eq(agreements.caseId, filter.caseId) : undefined,
			filter.status ? eq(agreements.status, filter.status) : undefined,
			visibleCase(agreements.caseId, visibility),
		);
		const [counted] = await this.#tx
			.select({ total: count() })
			.from(agreements)
			.where(where);
		const rows = await this.#tx
			.select({
				agreement: agreements,
				paidCents: sumCents(sql`${installments.paidCents}`),
				openCents: sumCents(balance(), isOpen()),
				overdueCents: sumCents(balance(), isOverdue(today)),
			})
			.from(agreements)
			.leftJoin(installments, eq(installments.agreementId, agreements.id))
			.where(where)
			.groupBy(agreements.id)
			.orderBy(desc(agreements.id))
			.limit(page.pageSize)
			.offset((page.page - 1) * page.pageSize);
		return { rows, total: counted?.total ?? 0 };
	}

	async listActiveMonthlyIds(): Promise<string[]> {
		const rows = await this.#tx
			.select({ id: agreements.id })
			.from(agreements)
			.where(isActiveMonthly());
		return rows.map(({ id }) => id);
	}

	/** Devolve `undefined` se, até conseguir a trava, o contrato foi encerrado. */
	async lockActiveMonthly(id: string): Promise<AgreementRecord | undefined> {
		const [row] = await this.#tx
			.select()
			.from(agreements)
			.where(and(eq(agreements.id, id), isActiveMonthly()))
			.for("update");
		return row;
	}

	async create(agreement: NewAgreement): Promise<AgreementRecord> {
		const [row] = await this.#tx
			.insert(agreements)
			.values(agreement)
			.returning();
		if (!row) throw new Error("agreement insert returned nothing");
		return row;
	}

	/** Diz se o contrato existe. */
	async update(id: string, patch: Partial<NewAgreement>): Promise<boolean> {
		const rows = await this.#tx
			.update(agreements)
			.set(patch)
			.where(eq(agreements.id, id))
			.returning({ id: agreements.id });
		return rows.length > 0;
	}
}

const isActiveMonthly = () =>
	and(eq(agreements.kind, "monthly"), eq(agreements.status, "active"));
