import {
	assertHuman,
	type CivilDate,
	type RequestContext,
} from "@rito/module-kit";
import { AgreementRepository } from "../../repositories/agreement-repository.ts";
import { InstallmentRepository } from "../../repositories/installment-repository.ts";
import { assertFinanceAccess } from "../finance-access.ts";
import { type FinanceUseCaseDeps, todayOf } from "../finance-deps.ts";
import { formatCents } from "../money.ts";
import { formatDate } from "../months.ts";
import {
	assertActive,
	assertClosingDate,
	effectiveEnd,
	fallsWithClosing,
	openTotal,
} from "./agreement-closing.ts";
import type { GetFeeAgreementUseCase } from "./getFeeAgreement-usecase.ts";
import { generateMonthly } from "./monthly-installments.ts";

export class CloseFeeAgreementUseCase {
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
		data: { endsOn: CivilDate; reason: string | null },
	) {
		assertHuman(ctx, "agreement.close");
		assertFinanceAccess(ctx);
		assertClosingDate(data.endsOn, todayOf(this.#deps));
		await this.#deps.db.run(ctx, async ({ tx, audit }) => {
			const agreements = new AgreementRepository(tx);
			const installments = new InstallmentRepository(tx);
			// Trava o contrato: encerrar e gerar parcela não podem acontecer ao mesmo tempo.
			const agreement = assertActive(
				await agreements.findById(id, { lock: true }),
			);
			const endsOn = effectiveEnd(agreement, data.endsOn);
			await generateMonthly(installments, { ...agreement, endsOn }, endsOn);
			await agreements.update(id, { status: "closed", endsOn });
			const open = await installments.lockOpenByAgreement(id);
			const dropped = open.filter((part) =>
				fallsWithClosing(agreement, part, endsOn),
			);
			if (dropped.length > 0) {
				await installments.cancelMany(
					dropped.map((part) => part.id),
					{
						at: this.#deps.now(),
						reason: data.reason ?? "Contrato encerrado",
					},
				);
			}
			await audit({
				action: "agreement.closed",
				entityType: "agreement",
				entityId: id,
				summary: `Contrato de honorários encerrado em ${formatDate(endsOn)}; ${dropped.length} parcela(s) cancelada(s), somando ${formatCents(openTotal(dropped))}.`,
			});
		});
		return this.#getFeeAgreement.execute(ctx, id);
	}
}
