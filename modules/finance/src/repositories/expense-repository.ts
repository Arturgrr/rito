import type { Transaction } from "@rito/db";
import type { CivilDate } from "@rito/module-kit";
import {
	and,
	between,
	count,
	desc,
	eq,
	gte,
	isNull,
	lte,
	sql,
} from "drizzle-orm";
import { expenses } from "../database/schema/index.ts";
import { sumCents } from "../database/sum-cents.ts";
import { type CaseVisibility, visibleCase } from "./linked-case-repository.ts";

export type ExpenseRecord = typeof expenses.$inferSelect;
export type NewExpense = typeof expenses.$inferInsert;

export interface ExpenseFilter {
	/** Dia do gasto, os dois incluídos. */
	from?: CivilDate | undefined;
	to?: CivilDate | undefined;
	clientId?: string | undefined;
	caseId?: string | undefined;
	reimbursable?: boolean | undefined;
}

export class ExpenseRepository {
	readonly #tx: Transaction;

	constructor(tx: Transaction) {
		this.#tx = tx;
	}

	async findById(id: string): Promise<ExpenseRecord | undefined> {
		const [row] = await this.#tx
			.select()
			.from(expenses)
			.where(eq(expenses.id, id));
		return row;
	}

	async exists(id: string): Promise<boolean> {
		const rows = await this.#tx
			.select({ id: expenses.id })
			.from(expenses)
			.where(eq(expenses.id, id));
		return rows.length > 0;
	}

	/** Inclui as canceladas. */
	async list(
		filter: ExpenseFilter,
		visibility: CaseVisibility,
		page: { page: number; pageSize: number },
	): Promise<{ rows: ExpenseRecord[]; total: number }> {
		const where = and(
			filter.from ? gte(expenses.spentOn, filter.from) : undefined,
			filter.to ? lte(expenses.spentOn, filter.to) : undefined,
			filter.clientId ? eq(expenses.clientId, filter.clientId) : undefined,
			filter.caseId ? eq(expenses.caseId, filter.caseId) : undefined,
			filter.reimbursable === undefined
				? undefined
				: eq(expenses.reimbursable, filter.reimbursable),
			visibleCase(expenses.caseId, visibility),
		);
		const [counted] = await this.#tx
			.select({ total: count() })
			.from(expenses)
			.where(where);
		const rows = await this.#tx
			.select()
			.from(expenses)
			.where(where)
			.orderBy(desc(expenses.spentOn), desc(expenses.id))
			.limit(page.pageSize)
			.offset((page.page - 1) * page.pageSize);
		return { rows, total: counted?.total ?? 0 };
	}

	/** Gasto no mês, sem as canceladas, e quanto disso o cliente reembolsa. */
	async sumSpent(
		month: { first: CivilDate; last: CivilDate },
		visibility: CaseVisibility,
	): Promise<{ expensesCents: number; reimbursableCents: number }> {
		const [spent] = await this.#tx
			.select({
				expensesCents: sumCents(sql`${expenses.amountCents}`),
				reimbursableCents: sumCents(
					sql`${expenses.amountCents}`,
					eq(expenses.reimbursable, true),
				),
			})
			.from(expenses)
			.where(
				and(
					isNull(expenses.cancelledAt),
					between(expenses.spentOn, month.first, month.last),
					visibleCase(expenses.caseId, visibility),
				),
			);
		return spent ?? { expensesCents: 0, reimbursableCents: 0 };
	}

	async create(expense: NewExpense): Promise<void> {
		await this.#tx.insert(expenses).values(expense);
	}

	/** Devolve `undefined` se a despesa não existe ou já foi cancelada. */
	async cancel(
		id: string,
		cancellation: { at: Date; reason: string },
	): Promise<ExpenseRecord | undefined> {
		const [row] = await this.#tx
			.update(expenses)
			.set({
				cancelledAt: cancellation.at,
				cancelReason: cancellation.reason,
			})
			.where(and(eq(expenses.id, id), isNull(expenses.cancelledAt)))
			.returning();
		return row;
	}
}
