import { assertNotAgent, type RequestContext } from "@rito/module-kit";
import {
	type PaymentFilter,
	PaymentRepository,
} from "../../repositories/payment-repository.ts";
import { withNames } from "../client-and-case.ts";
import { assertFinanceAccess } from "../finance-access.ts";
import type { FinanceUseCaseDeps } from "../finance-deps.ts";
import { describeInstallment } from "../installments/installment-views.ts";
import { toPaymentView } from "./payment-views.ts";

export class ListPaymentsUseCase {
	readonly #deps: FinanceUseCaseDeps;

	constructor(deps: FinanceUseCaseDeps) {
		this.#deps = deps;
	}

	async execute(
		ctx: RequestContext,
		input: PaymentFilter & { page: number; pageSize: number },
	) {
		assertNotAgent(ctx, "payment.list");
		assertFinanceAccess(ctx);
		const { page, pageSize, ...filter } = input;
		const { rows, total } = await this.#deps.db.run(ctx, ({ tx }) =>
			new PaymentRepository(tx).list(filter, { page, pageSize }),
		);
		const items = await withNames(
			this.#deps,
			ctx,
			rows.map(({ payment, installment, agreement }) => ({
				...toPaymentView(payment),
				installmentId: installment.id,
				agreementId: installment.agreementId,
				clientId: agreement.clientId,
				caseId: agreement.caseId,
				description: describeInstallment({ installment, agreement }),
			})),
		);
		return { items, total, page, pageSize };
	}
}
