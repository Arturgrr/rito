import type { CivilDate } from "@rito/module-kit";
import type {
	InstallmentRecord,
	InstallmentRepository,
} from "../../repositories/installment-repository.ts";
import type { PaymentRepository } from "../../repositories/payment-repository.ts";

/** Grava quanto a parcela já recebeu. Quem chama já travou a parcela e já gravou o pagamento ou estorno. */
export async function savePaidAmount(
	{
		installments,
		payments,
	}: { installments: InstallmentRepository; payments: PaymentRepository },
	installment: InstallmentRecord,
	paidCents: number,
): Promise<void> {
	let paidOn: CivilDate | null = null;
	if (paidCents === installment.amountCents) {
		paidOn = await payments.lastReceivedOn(installment.id);
	}
	await installments.update(installment.id, { paidCents, paidOn });
}
