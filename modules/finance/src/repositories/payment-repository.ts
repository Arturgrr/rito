import type { Transaction } from "@rito/db";
import type { CivilDate } from "@rito/module-kit";
import {
	and,
	asc,
	between,
	count,
	desc,
	eq,
	gte,
	inArray,
	isNull,
	lte,
	max,
	sql,
} from "drizzle-orm";
import {
	agreements,
	installments,
	payments,
} from "../database/schema/index.ts";
import { sumCents } from "../database/sum-cents.ts";
import type { InstallmentWithAgreement } from "./installment-repository.ts";
import { type CaseVisibility, visibleCase } from "./linked-case-repository.ts";

export { paymentMethods } from "../database/schema/index.ts";

export type PaymentRecord = typeof payments.$inferSelect;
export type NewPayment = typeof payments.$inferInsert;

export interface PaymentFilter {
	/** Dia do recebimento, os dois incluídos. */
	from?: CivilDate | undefined;
	to?: CivilDate | undefined;
	clientId?: string | undefined;
}

/** Pagamento nunca é apagado nem alterado; a única mudança é o estorno. */
export class PaymentRepository {
	readonly #tx: Transaction;

	constructor(tx: Transaction) {
		this.#tx = tx;
	}

	async findById(id: string): Promise<PaymentRecord | undefined> {
		const [row] = await this.#tx
			.select()
			.from(payments)
			.where(eq(payments.id, id));
		return row;
	}

	async findInstallmentId(id: string): Promise<string | undefined> {
		const [found] = await this.#tx
			.select({ installmentId: payments.installmentId })
			.from(payments)
			.where(eq(payments.id, id));
		return found?.installmentId;
	}

	/** Inclui os estornados. */
	async listByInstallments(
		installmentIds: readonly string[],
	): Promise<PaymentRecord[]> {
		return this.#tx
			.select()
			.from(payments)
			.where(inArray(payments.installmentId, [...installmentIds]))
			.orderBy(asc(payments.receivedOn), asc(payments.id));
	}

	/** Inclui os estornados. */
	async list(
		filter: PaymentFilter,
		visibility: CaseVisibility,
		page: { page: number; pageSize: number },
	): Promise<{
		rows: (InstallmentWithAgreement & { payment: PaymentRecord })[];
		total: number;
	}> {
		const where = and(
			filter.from ? gte(payments.receivedOn, filter.from) : undefined,
			filter.to ? lte(payments.receivedOn, filter.to) : undefined,
			filter.clientId ? eq(agreements.clientId, filter.clientId) : undefined,
			visibleCase(agreements.caseId, visibility),
		);
		const [counted] = await this.#tx
			.select({ total: count() })
			.from(payments)
			.innerJoin(installments, eq(installments.id, payments.installmentId))
			.innerJoin(agreements, eq(agreements.id, installments.agreementId))
			.where(where);
		const rows = await this.#tx
			.select({
				payment: payments,
				installment: installments,
				agreement: {
					clientId: agreements.clientId,
					caseId: agreements.caseId,
					description: agreements.description,
				},
			})
			.from(payments)
			.innerJoin(installments, eq(installments.id, payments.installmentId))
			.innerJoin(agreements, eq(agreements.id, installments.agreementId))
			.where(where)
			.orderBy(desc(payments.receivedOn), desc(payments.id))
			.limit(page.pageSize)
			.offset((page.page - 1) * page.pageSize);
		return { rows, total: counted?.total ?? 0 };
	}

	/** Dia mais recente entre os pagamentos não estornados da parcela. */
	async lastReceivedOn(installmentId: string): Promise<CivilDate | null> {
		const [last] = await this.#tx
			.select({ on: max(payments.receivedOn) })
			.from(payments)
			.where(
				and(
					eq(payments.installmentId, installmentId),
					isNull(payments.reversedAt),
				),
			);
		return last?.on ?? null;
	}

	/** Recebido no mês, sem os estornados, de qualquer parcela. */
	async sumReceived(
		month: { first: CivilDate; last: CivilDate },
		visibility: CaseVisibility,
	): Promise<number> {
		const [received] = await this.#tx
			.select({ cents: sumCents(sql`${payments.amountCents}`) })
			.from(payments)
			.innerJoin(installments, eq(installments.id, payments.installmentId))
			.innerJoin(agreements, eq(agreements.id, installments.agreementId))
			.where(
				and(
					isNull(payments.reversedAt),
					between(payments.receivedOn, month.first, month.last),
					visibleCase(agreements.caseId, visibility),
				),
			);
		return received?.cents ?? 0;
	}

	async create(payment: NewPayment): Promise<void> {
		await this.#tx.insert(payments).values(payment);
	}

	/** Devolve `undefined` se o pagamento não existe ou já foi estornado. */
	async reverse(
		id: string,
		reversal: { at: Date; userId: string; reason: string },
	): Promise<PaymentRecord | undefined> {
		const [row] = await this.#tx
			.update(payments)
			.set({
				reversedAt: reversal.at,
				reversedByUserId: reversal.userId,
				reversalReason: reversal.reason,
			})
			.where(and(eq(payments.id, id), isNull(payments.reversedAt)))
			.returning();
		return row;
	}
}
