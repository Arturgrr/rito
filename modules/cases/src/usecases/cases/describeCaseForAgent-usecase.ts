import type { RequestContext } from "@rito/module-kit";
import type { ListRecentCaseNotesUseCase } from "../notes/listRecentCaseNotes-usecase.ts";
import type { GetCaseUseCase } from "./getCase-usecase.ts";

const RECENT_NOTES = 10;

/** O caso e as últimas anotações, para um agente se situar numa chamada só. */
export class DescribeCaseForAgentUseCase {
	readonly #getCase: GetCaseUseCase;
	readonly #listRecentCaseNotes: ListRecentCaseNotesUseCase;

	constructor(deps: {
		getCase: GetCaseUseCase;
		listRecentCaseNotes: ListRecentCaseNotesUseCase;
	}) {
		this.#getCase = deps.getCase;
		this.#listRecentCaseNotes = deps.listRecentCaseNotes;
	}

	async execute(ctx: RequestContext, caseId: string) {
		return {
			...(await this.#getCase.execute(ctx, caseId)),
			recentNotes: await this.#listRecentCaseNotes.execute(
				ctx,
				caseId,
				RECENT_NOTES,
			),
		};
	}
}
