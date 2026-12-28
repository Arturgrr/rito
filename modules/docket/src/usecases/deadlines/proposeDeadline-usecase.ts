import type { CasesApi } from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import type { Logger, RequestContext } from "@rito/module-kit";
import type { DeadlineView } from "./deadline-views.ts";
import { type DeadlineInput, insertDeadline } from "./insert-deadline.ts";

interface Deps {
	db: ModuleDb;
	cases: CasesApi;
	logger: Logger;
}

/** Rascunho do agente: só vira prazo quando uma pessoa confirmar. */
export class ProposeDeadlineUseCase {
	readonly #deps: Deps;

	constructor(deps: Deps) {
		this.#deps = deps;
	}

	async execute(
		ctx: RequestContext,
		data: DeadlineInput & { caseId: string },
	): Promise<DeadlineView> {
		return insertDeadline(this.#deps, ctx, data, "agent");
	}
}
