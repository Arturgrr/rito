import { assertHuman, type RequestContext } from "@rito/module-kit";
import { AgreementRepository } from "../../repositories/agreement-repository.ts";
import { InstallmentRepository } from "../../repositories/installment-repository.ts";
import { SubmissionRepository } from "../../repositories/submission-repository.ts";
import { assertLinks } from "../client-and-case.ts";
import { assertFinanceAccess } from "../finance-access.ts";
import { type FinanceUseCaseDeps, todayOf } from "../finance-deps.ts";
import { addMonths } from "../months.ts";
import { type Submission, submitOnce } from "../submit-once.ts";
import { describeTerms, type FeeTerms, planTerms } from "./agreement-terms.ts";
import type { GetFeeAgreementUseCase } from "./getFeeAgreement-usecase.ts";
import { generateMonthly, MONTHS_AHEAD } from "./monthly-installments.ts";

export interface FeeAgreementInput extends Submission {
	clientId: string;
	caseId: string | null;
	description: string;
	notes: string | null;
	terms: FeeTerms;
}

export class CreateFeeAgreementUseCase {
	readonly #deps: FinanceUseCaseDeps;
	readonly #getFeeAgreement: GetFeeAgreementUseCase;

	constructor(
		deps: FinanceUseCaseDeps & { getFeeAgreement: GetFeeAgreementUseCase },
	) {
		this.#deps = deps;
		this.#getFeeAgreement = deps.getFeeAgreement;
	}

	async execute(ctx: RequestContext, data: FeeAgreementInput) {
		assertHuman(ctx, "agreement.create");
		assertFinanceAccess(ctx);
		const { terms, idempotencyKey: _, ...details } = data;
		const { columns, parts } = planTerms(terms, todayOf(this.#deps));
		await assertLinks(this.#deps, ctx, data);
		const id = await this.#deps.db.run(ctx, ({ tx, audit }) =>
			submitOnce(
				new SubmissionRepository(tx),
				ctx,
				"agreement",
				data,
				async (newId) => {
					const agreement = await new AgreementRepository(tx).create({
						...details,
						...columns,
						id: newId,
						kind: terms.kind,
						tenantId: ctx.tenantId,
					});
					const installments = new InstallmentRepository(tx);
					if (parts.length > 0) {
						await installments.create(
							parts.map((part) => ({
								...part,
								tenantId: ctx.tenantId,
								agreementId: newId,
							})),
						);
					}
					await generateMonthly(
						installments,
						agreement,
						addMonths(todayOf(this.#deps), MONTHS_AHEAD),
					);
					await audit({
						action: "agreement.created",
						entityType: "agreement",
						entityId: newId,
						summary: `Contrato de honorários criado: ${describeTerms(terms)}.`,
					});
				},
			),
		);
		return this.#getFeeAgreement.execute(ctx, id);
	}
}
