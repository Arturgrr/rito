import type { ModuleDb } from "@rito/db";
import type { RequestContext } from "@rito/module-kit";
import { TemplateRepository } from "../../repositories/template-repository.ts";
import { maskInline } from "../documents/personal-data.ts";

const MAX_ITEMS = 100;

/** O nome do modelo pode ter dado pessoal, e o agente não pode ver. */
export class ListDocumentTemplatesForAgentUseCase {
	readonly #db: ModuleDb;

	constructor(deps: { db: ModuleDb }) {
		this.#db = deps.db;
	}

	async execute(ctx: RequestContext) {
		const found = await this.#db.run(ctx, ({ tx }) =>
			new TemplateRepository(tx).list(),
		);
		return {
			templates: found.slice(0, MAX_ITEMS).map(({ id, name, kind }) => ({
				id,
				name: maskInline(name),
				kind,
			})),
			total: found.length,
		};
	}
}
