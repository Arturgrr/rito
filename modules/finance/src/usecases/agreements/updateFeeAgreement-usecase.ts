import { assertHuman, notFound, type RequestContext } from "@rito/module-kit";
import { AgreementRepository } from "../../repositories/agreement-repository.ts";
import { assertFinanceAccess } from "../finance-access.ts";
import type { FinanceUseCaseDeps } from "../finance-deps.ts";
import type { GetFeeAgreementUseCase } from "./getFeeAgreement-usecase.ts";

export class UpdateFeeAgreementUseCase {
	readonly #deps: FinanceUseCaseDeps;
	readonly #getFeeAgreement: GetFeeAgreementUseCase;

	constructor(
		deps: FinanceUseCaseDeps & { getFeeAgreement: GetFeeAgreementUseCase },
	) {
		this.#deps = deps;
		this.#getFeeAgreement = deps.getFeeAgreement;
	}

	async execute(
		ctx: RequestContext,
		id: string,
		data: { description?: string; notes?: string | null },
	) {
		assertHuman(ctx, "agreement.edit");
		assertFinanceAccess(ctx);
		await this.#deps.db.run(ctx, async ({ tx, audit }) => {
			if (!(await new AgreementRepository(tx).update(id, data))) {
				throw notFound("Contrato de honorários");
			}
			await audit({
				action: "agreement.edited",
				entityType: "agreement",
				entityId: id,
				summary: "Descrição ou observação do contrato de honorários alterada.",
			});
		});
		return this.#getFeeAgreement.execute(ctx, id);
	}
}
