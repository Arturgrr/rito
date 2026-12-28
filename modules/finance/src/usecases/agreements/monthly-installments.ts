import type { CivilDate } from "@rito/module-kit";
import type { AgreementRecord } from "../../repositories/agreement-repository.ts";
import type { InstallmentRepository } from "../../repositories/installment-repository.ts";
import { addMonths } from "../months.ts";
import type { InstallmentPlan } from "./agreement-terms.ts";

/** Meses de parcela mantidos à frente em contrato mensal, para o "previsto" do ano aparecer. */
export const MONTHS_AHEAD = 12;

/** Cria as parcelas do contrato mensal com vencimento até `through`. Nos outros tipos, não faz nada. */
export async function generateMonthly(
	installments: InstallmentRepository,
	agreement: AgreementRecord,
	through: CivilDate,
): Promise<void> {
	const { amountCents, firstDueOn, endsOn, tenantId, id } = agreement;
	if (agreement.kind !== "monthly" || !amountCents || !firstDueOn) return;
	const limit = endsOn && endsOn < through ? endsOn : through;
	const parts: InstallmentPlan[] = [];
	for (let index = 0; ; index += 1) {
		const dueOn = addMonths(firstDueOn, index);
		if (dueOn > limit) break;
		parts.push({
			number: index + 1,
			label: `${dueOn.slice(5, 7)}/${dueOn.slice(0, 4)}`,
			amountCents,
			dueOn,
		});
	}
	if (parts.length === 0) return;
	// O número é o mês do contrato: rodar de novo não duplica nem ressuscita parcela cancelada.
	await installments.createMissing(
		parts.map((part) => ({ ...part, tenantId, agreementId: id })),
	);
}
