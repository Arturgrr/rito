import type { ModuleDb } from "@rito/db";
import { notFound, type RequestContext } from "@rito/module-kit";
import { TemplateRepository } from "../../repositories/template-repository.ts";
import { type TemplateView, toTemplateView } from "./template-rules.ts";

export class GetDocumentTemplateUseCase {
	readonly #db: ModuleDb;

	constructor(deps: { db: ModuleDb }) {
		this.#db = deps.db;
	}

	async execute(ctx: RequestContext, id: string): Promise<TemplateView> {
		const row = await this.#db.run(ctx, ({ tx }) =>
			new TemplateRepository(tx).findById(id),
		);
		if (!row) throw notFound("Modelo");
		return toTemplateView(row);
	}
}
