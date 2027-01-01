import {
	AppError,
	assertHuman,
	notFound,
	type RequestContext,
} from "@rito/module-kit";
import { InstallmentRepository } from "../../repositories/installment-repository.ts";
import { PaymentRepository } from "../../repositories/payment-repository.ts";
import { assertFinanceAccess } from "../finance-access.ts";
import type { FinanceUseCaseDeps } from "../finance-deps.ts";
import {
	loadInstallment,
	lockInstallment,
} from "../installments/installment-rules.ts";
import { formatCents } from "../money.ts";
import { formatDate } from "../months.ts";
import { savePaidAmount } from "./paid-amount.ts";

export class ReversePaymentUseCase {
	readonly #deps: FinanceUseCaseDeps;

	constructor(deps: FinanceUseCaseDeps) {
		this.#deps = deps;
	}

	async execute(ctx: RequestContext, id: string, reason: string) {
		assertHuman(ctx, "payment.reverse");
		assertFinanceAccess(ctx);
		const { userId } = ctx.actor;
		const installmentId = await this.#deps.db.run(
			ctx,
			async ({ tx, audit }) => {
				const installments = new InstallmentRepository(tx);
				const payments = new PaymentRepository(tx);
				const foundId = await payments.findInstallmentId(id);
				if (!foundId) throw notFound("Pagamento");
				const installment = await lockInstallment(installments, foundId);
				const reversed = await payments.reverse(id, {
					at: this.#deps.now(),
					userId,
					reason,
				});
				if (!reversed) {
					throw new AppError("conflict", "Este pagamento já foi estornado.");
				}
				await savePaidAmount(
					{ installments, payments },
					installment,
					installment.paidCents - reversed.amountCents,
				);
				await audit({
					action: "payment.reversed",
					entityType: "payment",
					entityId: id,
					summary: `Pagamento de ${formatCents(reversed.amountCents)}, de ${formatDate(reversed.receivedOn)}, estornado.`,
				});
				return installment.id;
			},
		);
		return loadInstallment(this.#deps, ctx, installmentId);
	}
}
