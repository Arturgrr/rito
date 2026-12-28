import { caseCreated } from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import { assertHuman, type RequestContext } from "@rito/module-kit";
import { CaseRepository } from "../../repositories/case-repository.ts";
import type { GetClientSummariesUseCase } from "../clients/getClientSummaries-usecase.ts";
import {
	assertClientsUsable,
	type CaseInput,
	caseLabel,
	requireCase,
	searchableCase,
} from "./case-rules.ts";
import type { CaseViews } from "./case-views.ts";

export class CreateCaseUseCase {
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

	async execute(ctx: RequestContext, data: CaseInput) {
		assertHuman(ctx, "case.create");
		const clientIds = [...new Set(data.clientIds ?? [])];
		await assertClientsUsable(ctx, this.#getClientSummaries, clientIds);
		const loaded = await this.#db.run(ctx, async ({ tx, publish, audit }) => {
			const cases = new CaseRepository(tx, ctx);
			const { id } = await cases.create({
				tenantId: ctx.tenantId,
				title: data.title,
				searchText: searchableCase(data.title, data.opposingParty),
				area: data.area,
				status: data.status ?? "prospect",
				opposingParty: data.opposingParty,
				description: data.description,
				urgencyNotes: data.urgencyNotes,
			});
			await cases.linkClients(id, clientIds);
			await publish(caseCreated, { caseId: id });
			await audit({
				action: "case.created",
				entityType: "case",
				entityId: id,
				summary: `Caso ${caseLabel(data.title)} aberto.`,
			});
			return requireCase(cases, id);
		});
		return this.#views.detail(ctx, loaded);
	}
}
