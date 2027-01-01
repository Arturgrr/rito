import { AppError, type CivilDate, notFound } from "@rito/module-kit";
import type { AgreementRecord } from "../../repositories/agreement-repository.ts";
import type { InstallmentRecord } from "../../repositories/installment-repository.ts";
import { addMonths, assertPlausible } from "../months.ts";
import { MONTHS_AHEAD } from "./monthly-installments.ts";

export function assertClosingDate(endsOn: CivilDate, today: CivilDate): void {
	assertPlausible(endsOn, today);
	if (endsOn <= addMonths(today, MONTHS_AHEAD)) return;
	throw new AppError(
		"invalid_input",
		"Encerre com no máximo um ano de antecedência.",
	);
}

export function assertActive(
	row: AgreementRecord | undefined,
): AgreementRecord {
	if (!row) throw notFound("Contrato de honorários");
	if (row.status === "active") return row;
	throw new AppError("conflict", "Este contrato já foi encerrado.");
}

/** Contrato que já tinha fim não é esticado: encerrar depois criaria meses que ninguém contratou. */
export function effectiveEnd(
	agreement: AgreementRecord,
	chosen: CivilDate,
): CivilDate {
	const { endsOn } = agreement;
	return endsOn && endsOn < chosen ? endsOn : chosen;
}

/**
 * Diz se a parcela cai junto com o contrato. Vale o vencimento original, porque adiar o pagamento não
 * muda o mês trabalhado. Na dúvida a parcela fica: cobrança a mais aparece na tela, a menos some.
 */
export function fallsWithClosing(
	agreement: AgreementRecord,
	part: InstallmentRecord,
	endsOn: CivilDate,
): boolean {
	// Êxito lançado já foi ganho.
	if (agreement.kind === "success_fee" || !agreement.firstDueOn) return false;
	if (addMonths(agreement.firstDueOn, part.number - 1) <= endsOn) return false;
	return agreement.kind === "monthly" || part.dueOn > endsOn;
}

export function openTotal(parts: readonly InstallmentRecord[]): number {
	return parts.reduce(
		(sum, part) => sum + part.amountCents - part.paidCents,
		0,
	);
}
