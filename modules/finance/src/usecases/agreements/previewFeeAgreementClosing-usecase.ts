import {
	assertNotAgent,
	type CivilDate,
	type RequestContext,
} from "@rito/module-kit";
import { AgreementRepository } from "../../repositories/agreement-repository.ts";
import { InstallmentRepository } from "../../repositories/installment-repository.ts";
import { assertFinanceAccess } from "../finance-access.ts";
import { type FinanceUseCaseDeps, todayOf } from "../finance-deps.ts";
import { toInstallmentView } from "../installments/installment-views.ts";
import {
	assertActive,
	assertClosingDate,
	effectiveEnd,
	fallsWithClosing,
	openTotal,
} from "./agreement-closing.ts";

/** O que `closeFeeAgreement` faria com a mesma data, para a pessoa conferir antes. Não grava nada. */
export class PreviewFeeAgreementClosingUseCase {
	readonly #deps: FinanceUseCaseDeps;

	constructor(deps: FinanceUseCaseDeps) {
		this.#deps = deps;
	}

	async execute(ctx: RequestContext, id: string, chosen: CivilDate) {
		assertNotAgent(ctx, "agreement.preview_closing");
		assertFinanceAccess(ctx);
		const today = todayOf(this.#deps);
		assertClosingDate(chosen, today);
		return this.#deps.db.run(ctx, async ({ tx }) => {
			const agreement = assertActive(
				await new AgreementRepository(tx).findById(id),
			);
			const endsOn = effectiveEnd(agreement, chosen);
			const open = await new InstallmentRepository(tx).listOpenByAgreement(id);
			const dropped = open.filter((part) =>
				fallsWithClosing(agreement, part, endsOn),
			);
			return {
				endsOn,
				cancelledCents: openTotal(dropped),
				installments: dropped.map((installment) => {
					const view = toInstallmentView({ installment, agreement }, today);
					return {
						id: view.id,
						description: view.description,
						dueOn: view.dueOn,
						openCents: view.openCents,
					};
				}),
			};
		});
	}
}
