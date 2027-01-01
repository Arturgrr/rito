import type { ModuleDb } from "@rito/db";
import { AppError, assertHuman, type RequestContext } from "@rito/module-kit";
import { CaseRepository } from "../../repositories/case-repository.ts";
import type { GetClientSummariesUseCase } from "../clients/getClientSummaries-usecase.ts";
import {
	assertClientsUsable,
	type CaseInput,
	caseLabel,
	lockCase,
	requireCase,
	searchableCase,
} from "./case-rules.ts";
import type { CaseViews } from "./case-views.ts";

export class UpdateCaseUseCase {
	readonly #db: ModuleDb;
	readonly #views: CaseViews;
	readonly #getClientSummaries: GetClientSummariesUseCase;

	constructor(deps: {
		db: ModuleDb;
		views: CaseViews;
		getClientSummaries: GetClientSummariesUseCase;
	}) {
		this.#db = deps.db;
		this.#views = deps.views;
		this.#getClientSummaries = deps.getClientSummaries;
	}

	async execute(ctx: RequestContext, id: string, patch: Partial<CaseInput>) {
		assertHuman(ctx, "case.update");
		const { clientIds, ...fields } = patch;
		const wanted = clientIds && [...new Set(clientIds)];
		if (wanted) {
			const current = await this.#db.run(ctx, ({ tx }) =>
				requireCase(new CaseRepository(tx, ctx), id),
			);
			// Cliente que já estava no caso continua valendo mesmo arquivado.
			await assertClientsUsable(
				ctx,
				this.#getClientSummaries,
				wanted.filter((clientId) => !current.clientIds.includes(clientId)),
			);
		}
		const loaded = await this.#db.run(ctx, async ({ tx, audit }) => {
			const cases = new CaseRepository(tx, ctx);
			const current = await lockCase(cases, id);
			if (current.status === "closed" && fields.status) {
				throw new AppError(
					"conflict",
					"Este caso está encerrado. Reabra o caso para mudar a situação.",
				);
			}
			await cases.update(id, {
				...fields,
				searchText: searchableCase(
					fields.title ?? current.title,
					fields.opposingParty === undefined
						? current.opposingParty
						: fields.opposingParty,
				),
			});
			if (wanted) {
				await cases.unlinkClientsExcept(id, wanted);
				await cases.linkClients(id, wanted);
			}
			await audit({
				action: "case.updated",
				entityType: "case",
				entityId: id,
				summary: `Dados do caso ${caseLabel(fields.title ?? current.title)} alterados.`,
			});
			return requireCase(cases, id);
		});
		return this.#views.detail(ctx, loaded);
	}
}
