import { assertNotAgent, type RequestContext } from "@rito/module-kit";
import {
	type AgreementFilter,
	AgreementRepository,
} from "../../repositories/agreement-repository.ts";
import { withNames } from "../client-and-case.ts";
import { assertFinanceAccess } from "../finance-access.ts";
import { type FinanceUseCaseDeps, todayOf } from "../finance-deps.ts";
import { toAgreementView } from "./agreement-views.ts";

export class ListFeeAgreementsUseCase {
	readonly #deps: FinanceUseCaseDeps;

	constructor(deps: FinanceUseCaseDeps) {
		this.#deps = deps;
	}

	async execute(
		ctx: RequestContext,
		input: AgreementFilter & { page: number; pageSize: number },
	) {
		assertNotAgent(ctx, "agreement.list");
		assertFinanceAccess(ctx);
		const { page, pageSize, ...filter } = input;
		const today = todayOf(this.#deps);
		const { rows, total } = await this.#deps.db.run(ctx, ({ tx }) =>
			new AgreementRepository(tx).list(filter, today, { page, pageSize }),
		);
		const named = await withNames(
			this.#deps,
			ctx,
			rows.map(({ agreement, ...totals }) => ({ ...agreement, ...totals })),
		);
		return {
			items: named.map((row) => ({
				...toAgreementView(row),
				paidCents: row.paidCents,
				openCents: row.openCents,
				overdueCents: row.overdueCents,
			})),
			total,
			page,
			pageSize,
		};
	}
}
