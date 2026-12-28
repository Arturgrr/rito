import type { CasesApi } from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import {
	assertHuman,
	type Logger,
	type RequestContext,
} from "@rito/module-kit";
import type { DeadlineView } from "./deadline-views.ts";
import { type DeadlineInput, insertDeadline } from "./insert-deadline.ts";

interface Deps {
	db: ModuleDb;
	cases: CasesApi;
	logger: Logger;
}

/** Criado por uma pessoa, já nasce confirmado. */
export class CreateDeadlineUseCase {
	readonly #deps: Deps;

	constructor(deps: Deps) {
		this.#deps = deps;
	}

	async execute(
		ctx: RequestContext,
		data: DeadlineInput,
	): Promise<DeadlineView> {
		assertHuman(ctx, "deadline.create");
		return insertDeadline(this.#deps, ctx, data, "manual");
	}
}
