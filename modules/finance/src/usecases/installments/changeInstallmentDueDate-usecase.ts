import {
	assertHuman,
	type CivilDate,
	type RequestContext,
} from "@rito/module-kit";
import { InstallmentRepository } from "../../repositories/installment-repository.ts";
import { assertFinanceAccess } from "../finance-access.ts";
import { type FinanceUseCaseDeps, todayOf } from "../finance-deps.ts";
import { assertPlausible, formatDate } from "../months.ts";
import {
	assertOpen,
	loadInstallment,
	lockInstallment,
} from "./installment-rules.ts";

export class ChangeInstallmentDueDateUseCase {
	readonly #deps: FinanceUseCaseDeps;

	constructor(deps: FinanceUseCaseDeps) {
		this.#deps = deps;
	}

	async execute(ctx: RequestContext, id: string, dueOn: CivilDate) {
		assertHuman(ctx, "installment.change_due_date");
		assertFinanceAccess(ctx);
		assertPlausible(dueOn, todayOf(this.#deps));
		await this.#deps.db.run(ctx, async ({ tx, audit }) => {
			const installments = new InstallmentRepository(tx);
			const before = await lockInstallment(installments, id);
			assertOpen(before);
			await installments.update(id, { dueOn });
			await audit({
				action: "installment.due_date_changed",
				entityType: "installment",
				entityId: id,
				summary: `Vencimento de ${formatDate(before.dueOn)} mudou para ${formatDate(dueOn)}.`,
			});
		});
		return loadInstallment(this.#deps, ctx, id);
	}
}
