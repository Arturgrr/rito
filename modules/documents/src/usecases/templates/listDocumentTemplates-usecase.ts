import type { ModuleDb } from "@rito/db";
import type { RequestContext } from "@rito/module-kit";
import { TemplateRepository } from "../../repositories/template-repository.ts";

export class ListDocumentTemplatesUseCase {
	readonly #db: ModuleDb;

	constructor(deps: { db: ModuleDb }) {
		this.#db = deps.db;
	}

	async execute(ctx: RequestContext) {
		return this.#db.run(ctx, ({ tx }) => new TemplateRepository(tx).list());
	}
}
