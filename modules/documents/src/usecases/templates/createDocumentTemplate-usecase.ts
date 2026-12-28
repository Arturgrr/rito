import type { ModuleDb } from "@rito/db";
import { assertHuman, type RequestContext } from "@rito/module-kit";
import { TemplateRepository } from "../../repositories/template-repository.ts";
import { normalizeContent } from "../documents/content.ts";
import {
	rethrowDuplicateName,
	type TemplateInput,
	toTemplateView,
} from "./template-rules.ts";

export class CreateDocumentTemplateUseCase {
	readonly #db: ModuleDb;

	constructor(deps: { db: ModuleDb }) {
		this.#db = deps.db;
	}

	async execute(ctx: RequestContext, data: TemplateInput) {
		assertHuman(ctx, "template.create");
		const content = normalizeContent(data.content);
		return this.#db
			.run(ctx, async ({ tx, audit }) => {
				const template = await new TemplateRepository(tx).create({
					...data,
					content,
					tenantId: ctx.tenantId,
				});
				await audit({
					action: "template.created",
					entityType: "template",
					entityId: template.id,
					summary: "Modelo de documento criado.",
				});
				return toTemplateView(template);
			})
			.catch(rethrowDuplicateName);
	}
}
