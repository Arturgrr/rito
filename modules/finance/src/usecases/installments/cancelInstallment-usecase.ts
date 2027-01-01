import { assertHuman, type RequestContext } from "@rito/module-kit";
import { InstallmentRepository } from "../../repositories/installment-repository.ts";
import { assertFinanceAccess } from "../finance-access.ts";
import type { FinanceUseCaseDeps } from "../finance-deps.ts";
import { formatCents } from "../money.ts";
import {
	assertOpen,
	loadInstallment,
	lockInstallment,
} from "./installment-rules.ts";

/** Perdoa o que falta. O que já foi pago continua recebido. */
export class CancelInstallmentUseCase {
	readonly #deps: FinanceUseCaseDeps;

	constructor(deps: FinanceUseCaseDeps) {
		this.#deps = deps;
	}

	async execute(ctx: RequestContext, id: string, reason: string) {
		assertHuman(ctx, "installment.cancel");
		assertFinanceAccess(ctx);
		await this.#deps.db.run(ctx, async ({ tx, audit }) => {
			const installments = new InstallmentRepository(tx);
			const before = await lockInstallment(installments, id);
			assertOpen(before);
			await installments.update(id, {
				cancelledAt: this.#deps.now(),
				cancelReason: reason,
			});
			await audit({
				action: "installment.cancelled",
				entityType: "installment",
				entityId: id,
				summary: `Parcela cancelada; ${formatCents(before.amountCents - before.paidCents)} deixou de ser cobrado.`,
			});
		});
		return loadInstallment(this.#deps, ctx, id);
	}
}
