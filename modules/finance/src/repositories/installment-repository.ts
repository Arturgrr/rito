import type { Transaction } from "@rito/db";
import type { CivilDate } from "@rito/module-kit";
import {
	and,
	asc,
	between,
	count,
	eq,
	gte,
	inArray,
	isNotNull,
	isNull,
	lt,
	lte,
	max,
	type SQL,
	sql,
} from "drizzle-orm";
import { agreements, installments } from "../database/schema/index.ts";
import { sumCents } from "../database/sum-cents.ts";
import { type CaseVisibility, visibleCase } from "./linked-case-repository.ts";

export type InstallmentRecord = typeof installments.$inferSelect;
export type NewInstallment = typeof installments.$inferInsert;

/** A parcela com o que ela herda do contrato. */
export interface InstallmentWithAgreement {
	installment: InstallmentRecord;
	agreement: Pick<
		typeof agreements.$inferSelect,
		"clientId" | "caseId" | "description"
	>;
}

export interface InstallmentFilter {
	/** `receivable` são todas as em aberto, inclusive vencidas. */
	status?: "receivable" | "overdue" | "paid" | "cancelled" | undefined;
	clientId?: string | undefined;
	caseId?: string | undefined;
	/** Vencimento, os dois dias incluídos. */
	from?: CivilDate | undefined;
	to?: CivilDate | undefined;
}

export class InstallmentRepository {
	readonly #tx: Transaction;

	constructor(tx: Transaction) {
		this.#tx = tx;
	}

	async findWithAgreement(
		id: string,
	): Promise<InstallmentWithAgreement | undefined> {
		const [row] = await this.#tx
			.select(withAgreement)
			.from(installments)
			.innerJoin(agreements, eq(agreements.id, installments.agreementId))
			.where(eq(installments.id, id));
		return row;
	}

	/** Trava a linha até o fim da transação. */
	async lock(id: string): Promise<InstallmentRecord | undefined> {
		const [row] = await this.#tx
			.select()
			.from(installments)
			.where(eq(installments.id, id))
			.for("update");
		return row;
	}

	async listByAgreement(agreementId: string): Promise<InstallmentRecord[]> {
		return this.#tx
			.select()
			.from(installments)
			.where(eq(installments.agreementId, agreementId))
			.orderBy(asc(installments.dueOn), asc(installments.number));
	}

	async listOpenByAgreement(agreementId: string): Promise<InstallmentRecord[]> {
		return this.#tx
			.select()
			.from(installments)
			.where(and(eq(installments.agreementId, agreementId), isOpen()))
			.orderBy(asc(installments.dueOn), asc(installments.number));
	}

	/** Trava as linhas, na ordem do id. */
	async lockOpenByAgreement(agreementId: string): Promise<InstallmentRecord[]> {
		return this.#tx
			.select()
			.from(installments)
			.where(and(eq(installments.agreementId, agreementId), isOpen()))
			.orderBy(asc(installments.id))
			.for("update");
	}

	async list(
		filter: InstallmentFilter,
		today: CivilDate,
		page: { page: number; pageSize: number },
	): Promise<{ rows: InstallmentWithAgreement[]; total: number }> {
		const where = and(
			filter.status ? hasStatus(filter.status, today) : undefined,
			filter.clientId ? eq(agreements.clientId, filter.clientId) : undefined,
			filter.caseId ? eq(agreements.caseId, filter.caseId) : undefined,
			filter.from ? gte(installments.dueOn, filter.from) : undefined,
			filter.to ? lte(installments.dueOn, filter.to) : undefined,
		);
		const [counted] = await this.#tx
			.select({ total: count() })
			.from(installments)
			.innerJoin(agreements, eq(agreements.id, installments.agreementId))
			.where(where);
		const rows = await this.#tx
			.select(withAgreement)
			.from(installments)
			.innerJoin(agreements, eq(agreements.id, installments.agreementId))
			.where(where)
			.orderBy(asc(installments.dueOn), asc(installments.id))
			.limit(page.pageSize)
			.offset((page.page - 1) * page.pageSize);
		return { rows, total: counted?.total ?? 0 };
	}

	/** Em aberto com vencimento até `until`, da mais antiga para a mais nova. */
	async listReceivable(
		filter: {
			until: CivilDate;
			/** Só as vencidas, contando deste dia. */
			overdueOn?: CivilDate | undefined;
		},
		visibility: CaseVisibility,
	): Promise<InstallmentWithAgreement[]> {
		return this.#tx
			.select(withAgreement)
			.from(installments)
			.innerJoin(agreements, eq(agreements.id, installments.agreementId))
			.where(
				and(
					isOpen(),
					lte(installments.dueOn, filter.until),
					visibleCase(agreements.caseId, visibility),
					filter.overdueOn ? isOverdue(filter.overdueOn) : undefined,
				),
			)
			.orderBy(asc(installments.dueOn), asc(installments.id));
	}

	/**
	 * Previsto: o que vence no mês, pago ou não (da cancelada, só o que foi pago). Atrasado: o que
	 * venceu até o fim do mês, inclusive de meses anteriores, e em `today` já passou.
	 */
	async sumDue(
		month: { first: CivilDate; last: CivilDate },
		today: CivilDate,
		visibility: CaseVisibility,
	): Promise<{ expectedCents: number; overdueCents: number }> {
		const [due] = await this.#tx
			.select({
				expectedCents: sumCents(
					sql`case when ${installments.cancelledAt} is null then ${installments.amountCents} else ${installments.paidCents} end`,
					between(installments.dueOn, month.first, month.last),
				),
				overdueCents: sumCents(balance(), isOverdue(today)),
			})
			.from(installments)
			.innerJoin(agreements, eq(agreements.id, installments.agreementId))
			.where(
				and(
					lte(installments.dueOn, month.last),
					visibleCase(agreements.caseId, visibility),
				),
			);
		return due ?? { expectedCents: 0, overdueCents: 0 };
	}

	/** Zero quando o contrato ainda não tem parcela. */
	async lastNumber(agreementId: string): Promise<number> {
		const [last] = await this.#tx
			.select({ number: max(installments.number) })
			.from(installments)
			.where(eq(installments.agreementId, agreementId));
		return last?.number ?? 0;
	}

	async create(parts: NewInstallment[]): Promise<void> {
		await this.#tx.insert(installments).values(parts);
	}

	/** Pula a que já existe com o mesmo número no contrato, mesmo cancelada. */
	async createMissing(parts: NewInstallment[]): Promise<void> {
		await this.#tx.insert(installments).values(parts).onConflictDoNothing();
	}

	async update(id: string, patch: Partial<NewInstallment>): Promise<void> {
		await this.#tx
			.update(installments)
			.set(patch)
			.where(eq(installments.id, id));
	}

	async cancelMany(
		ids: readonly string[],
		cancellation: { at: Date; reason: string },
	): Promise<void> {
		await this.#tx
			.update(installments)
			.set({
				cancelledAt: cancellation.at,
				cancelReason: cancellation.reason,
			})
			.where(inArray(installments.id, [...ids]));
	}
}

const withAgreement = {
	installment: installments,
	agreement: {
		clientId: agreements.clientId,
		caseId: agreements.caseId,
		description: agreements.description,
	},
};

export const isOpen = () =>
	and(isNull(installments.cancelledAt), isNull(installments.paidOn));

/** Vence hoje ainda está em dia; atrasa a partir de amanhã. */
export const isOverdue = (today: CivilDate) =>
	and(isOpen(), lt(installments.dueOn, today));

/** Quanto falta receber da parcela. */
export const balance = () =>
	sql`${installments.amountCents} - ${installments.paidCents}`;

function hasStatus(
	status: NonNullable<InstallmentFilter["status"]>,
	today: CivilDate,
): SQL | undefined {
	switch (status) {
		case "receivable":
			return isOpen();
		case "overdue":
			return isOverdue(today);
		case "paid":
			return isNotNull(installments.paidOn);
		case "cancelled":
			return isNotNull(installments.cancelledAt);
	}
}
