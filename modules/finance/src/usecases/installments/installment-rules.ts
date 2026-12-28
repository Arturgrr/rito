import { AppError, notFound, type RequestContext } from "@rito/module-kit";
import {
	type InstallmentRecord,
	InstallmentRepository,
} from "../../repositories/installment-repository.ts";
import { withNames } from "../client-and-case.ts";
import { type FinanceUseCaseDeps, todayOf } from "../finance-deps.ts";
import { toInstallmentView } from "./installment-views.ts";

/** Todo pagamento, estorno e cancelamento passa por esta trava, então a soma nunca disputa. */
export async function lockInstallment(
	installments: InstallmentRepository,
	id: string,
): Promise<InstallmentRecord> {
	const row = await installments.lock(id);
	if (!row) throw notFound("Parcela");
	return row;
}

export function assertOpen(installment: InstallmentRecord): void {
	if (installment.cancelledAt) {
		throw new AppError("conflict", "Esta parcela foi cancelada.");
	}
	if (installment.paidOn) {
		throw new AppError("conflict", "Esta parcela já está paga.");
	}
}

/** A parcela como a tela mostra depois de uma mudança já gravada. */
export async function loadInstallment(
	deps: FinanceUseCaseDeps,
	ctx: RequestContext,
	id: string,
) {
	const row = await deps.db.run(ctx, ({ tx }) =>
		new InstallmentRepository(tx).findWithAgreement(id),
	);
	if (!row) throw notFound("Parcela");
	const [named] = await withNames(deps, ctx, [
		toInstallmentView(row, todayOf(deps)),
	]);
	if (!named) throw notFound("Parcela");
	return named;
}
