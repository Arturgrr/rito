import {
	AppError,
	assertHuman,
	type CivilDate,
	type RequestContext,
} from "@rito/module-kit";
import { AgreementRepository } from "../../repositories/agreement-repository.ts";
import { InstallmentRepository } from "../../repositories/installment-repository.ts";
import { SubmissionRepository } from "../../repositories/submission-repository.ts";
import { assertFinanceAccess } from "../finance-access.ts";
import { type FinanceUseCaseDeps, todayOf } from "../finance-deps.ts";
import { formatBasisPoints, formatCents, percentOf } from "../money.ts";
import { assertPlausible, formatDate } from "../months.ts";
import { type Submission, submitOnce } from "../submit-once.ts";
import { assertActive } from "./agreement-closing.ts";
import type { GetFeeAgreementUseCase } from "./getFeeAgreement-usecase.ts";

/** Êxito não tem parcela até o cliente ganhar algo: uma pessoa informa a base e o Rito calcula. */
export class ChargeSuccessFeeUseCase {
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
		data: Submission & { baseCents: number; dueOn: CivilDate },
	) {
		assertHuman(ctx, "agreement.charge_success_fee");
		assertFinanceAccess(ctx);
		assertPlausible(data.dueOn, todayOf(this.#deps));
		await this.#deps.db.run(ctx, ({ tx, audit }) =>
			submitOnce(
				new SubmissionRepository(tx),
				ctx,
				`success_fee:${id}`,
				data,
				async (newId) => {
					const agreement = assertActive(
						await new AgreementRepository(tx).findById(id, { lock: true }),
					);
					if (!agreement.successFeeBps) {
						throw new AppError(
							"unprocessable",
							"Este contrato não tem honorários de êxito.",
						);
					}
					const amountCents = percentOf(
						data.baseCents,
						agreement.successFeeBps,
					);
					if (amountCents === 0) {
						throw new AppError(
							"unprocessable",
							"O percentual sobre este valor dá menos de um centavo.",
						);
					}
					const installments = new InstallmentRepository(tx);
					const number = (await installments.lastNumber(id)) + 1;
					const label = `${formatBasisPoints(agreement.successFeeBps)} de ${formatCents(data.baseCents)}`;
					await installments.create([
						{
							id: newId,
							tenantId: ctx.tenantId,
							agreementId: id,
							number,
							label,
							amountCents,
							dueOn: data.dueOn,
						},
					]);
					await audit({
						action: "agreement.success_fee_charged",
						entityType: "agreement",
						entityId: id,
						summary: `Honorários de êxito lançados: ${label}, ${formatCents(amountCents)}, vencimento ${formatDate(data.dueOn)}.`,
					});
				},
			),
		);
		return this.#getFeeAgreement.execute(ctx, id);
	}
}
