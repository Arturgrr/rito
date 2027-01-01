import {
	assertNotAgent,
	notFound,
	type RequestContext,
} from "@rito/module-kit";
import { AgreementRepository } from "../../repositories/agreement-repository.ts";
import { InstallmentRepository } from "../../repositories/installment-repository.ts";
import { PaymentRepository } from "../../repositories/payment-repository.ts";
import { withNames } from "../client-and-case.ts";
import { assertFinanceAccess } from "../finance-access.ts";
import { type FinanceUseCaseDeps, todayOf } from "../finance-deps.ts";
import { toInstallmentView } from "../installments/installment-views.ts";
import { toPaymentView } from "../payments/payment-views.ts";
import { toAgreementView } from "./agreement-views.ts";

/** O contrato com as parcelas e os pagamentos de cada uma. */
export class GetFeeAgreementUseCase {
	readonly #deps: FinanceUseCaseDeps;

	constructor(deps: FinanceUseCaseDeps) {
		this.#deps = deps;
	}

	async execute(ctx: RequestContext, id: string) {
		assertNotAgent(ctx, "agreement.get");
		assertFinanceAccess(ctx);
		const today = todayOf(this.#deps);
		const found = await this.#deps.db.run(ctx, async ({ tx }) => {
			const agreement = await new AgreementRepository(tx).findById(id);
			if (!agreement) throw notFound("Contrato de honorários");
			const parts = await new InstallmentRepository(tx).listByAgreement(id);
			const received = await new PaymentRepository(tx).listByInstallments(
				parts.map((part) => part.id),
			);
			return { agreement, parts, received };
		});
		const [named] = await withNames(this.#deps, ctx, [found.agreement]);
		if (!named) throw notFound("Contrato de honorários");
		return {
			...toAgreementView(named),
			installments: found.parts.map((part) => ({
				...toInstallmentView(
					{ installment: part, agreement: found.agreement },
					today,
				),
				payments: found.received
					.filter((payment) => payment.installmentId === part.id)
					.map(toPaymentView),
			})),
		};
	}
}
