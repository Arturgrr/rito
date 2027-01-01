import type { ModuleDb } from "@rito/db";
import { assertHuman, notFound, type RequestContext } from "@rito/module-kit";
import { TemplateRepository } from "../../repositories/template-repository.ts";

export class ArchiveDocumentTemplateUseCase {
	readonly #db: ModuleDb;

	constructor(deps: { db: ModuleDb }) {
		this.#db = deps.db;
	}

	async execute(ctx: RequestContext, id: string) {
		assertHuman(ctx, "template.archive");
		await this.#db.run(ctx, async ({ tx, audit }) => {
			const archived = await new TemplateRepository(tx).archive(id, new Date());
			if (!archived) throw notFound("Modelo");
			await audit({
				action: "template.archived",
				entityType: "template",
				entityId: id,
				summary: "Modelo de documento arquivado.",
			});
		});
	}
}
