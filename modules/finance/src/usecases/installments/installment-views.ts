import type { CivilDate } from "@rito/module-kit";
import type {
	InstallmentRecord,
	InstallmentWithAgreement,
} from "../../repositories/installment-repository.ts";

export function describeInstallment({
	installment,
	agreement,
}: InstallmentWithAgreement): string {
	return installment.label
		? `${agreement.description} (${installment.label})`
		: agreement.description;
}

export function toInstallmentView(
	{ installment, agreement }: InstallmentWithAgreement,
	today: CivilDate,
) {
	return {
		id: installment.id,
		agreementId: installment.agreementId,
		clientId: agreement.clientId,
		caseId: agreement.caseId,
		description: describeInstallment({ installment, agreement }),
		number: installment.number,
		amountCents: installment.amountCents,
		paidCents: installment.paidCents,
		openCents: installment.cancelledAt
			? 0
			: installment.amountCents - installment.paidCents,
		dueOn: installment.dueOn,
		paidOn: installment.paidOn,
		status: statusOf(installment, today),
		cancelReason: installment.cancelReason,
	};
}

function statusOf(installment: InstallmentRecord, today: CivilDate) {
	if (installment.cancelledAt) return "cancelled" as const;
	if (installment.paidOn) return "paid" as const;
	return installment.dueOn < today ? ("overdue" as const) : ("open" as const);
}
