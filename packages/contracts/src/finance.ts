import type { CivilDate, RequestContext } from "@rito/module-kit";

/** Dinheiro é sempre inteiro em centavos. */
export interface InstallmentSummary {
	id: string;
	clientId: string;
	caseId: string | null;
	description: string;
	amountCents: number;
	/** Já recebido. O que falta é `amountCents - paidCents`. */
	paidCents: number;
	dueOn: CivilDate;
	paidOn: CivilDate | null;
}

export interface FinanceApi {
	/** Parcelas não pagas com vencimento até `until`, incluindo as vencidas. */
	listReceivables(
		ctx: RequestContext,
		input: { until: CivilDate },
	): Promise<InstallmentSummary[]>;
}
