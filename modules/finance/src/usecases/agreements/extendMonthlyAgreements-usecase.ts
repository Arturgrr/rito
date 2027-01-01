import { assertNotAgent, type RequestContext } from "@rito/module-kit";
import { AgreementRepository } from "../../repositories/agreement-repository.ts";
import { InstallmentRepository } from "../../repositories/installment-repository.ts";
import { assertFinanceAccess } from "../finance-access.ts";
import { type FinanceUseCaseDeps, todayOf } from "../finance-deps.ts";
import { addMonths } from "../months.ts";
import { generateMonthly, MONTHS_AHEAD } from "./monthly-installments.ts";

/** Mantém as parcelas dos próximos meses criadas em cada contrato mensal ativo. */
export class ExtendMonthlyAgreementsUseCase {
	readonly #deps: FinanceUseCaseDeps;

	constructor(deps: FinanceUseCaseDeps) {
		this.#deps = deps;
	}

	async execute(ctx: RequestContext): Promise<void> {
		assertNotAgent(ctx, "agreement.extend_monthly");
		assertFinanceAccess(ctx);
		const through = addMonths(todayOf(this.#deps), MONTHS_AHEAD);
		const ids = await this.#deps.db.run(ctx, ({ tx }) =>
			new AgreementRepository(tx).listActiveMonthlyIds(),
		);
		for (const id of ids) {
			await this.#deps.db.run(ctx, async ({ tx }) => {
				const agreement = await new AgreementRepository(tx).lockActiveMonthly(
					id,
				);
				if (!agreement) return;
				await generateMonthly(
					new InstallmentRepository(tx),
					agreement,
					through,
				);
			});
		}
	}
}
