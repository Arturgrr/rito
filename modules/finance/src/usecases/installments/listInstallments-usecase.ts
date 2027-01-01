import { assertNotAgent, type RequestContext } from "@rito/module-kit";
import {
	type InstallmentFilter,
	InstallmentRepository,
} from "../../repositories/installment-repository.ts";
import { withNames } from "../client-and-case.ts";
import { assertFinanceAccess } from "../finance-access.ts";
import { type FinanceUseCaseDeps, todayOf } from "../finance-deps.ts";
import { toInstallmentView } from "./installment-views.ts";

export class ListInstallmentsUseCase {
	readonly #deps: FinanceUseCaseDeps;

	constructor(deps: FinanceUseCaseDeps) {
		this.#deps = deps;
	}

	async execute(
		ctx: RequestContext,
		input: InstallmentFilter & { page: number; pageSize: number },
	) {
		assertNotAgent(ctx, "installment.list");
		assertFinanceAccess(ctx);
		const { page, pageSize, ...filter } = input;
		const today = todayOf(this.#deps);
		const { rows, total } = await this.#deps.db.run(ctx, ({ tx }) =>
			new InstallmentRepository(tx).list(filter, today, { page, pageSize }),
		);
		const items = await withNames(
			this.#deps,
			ctx,
			rows.map((row) => toInstallmentView(row, today)),
		);
		return { items, total, page, pageSize };
	}
}
