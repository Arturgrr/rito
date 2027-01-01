import type { ModuleDb } from "@rito/db";
import {
	AppError,
	assertHuman,
	notFound,
	type RequestContext,
} from "@rito/module-kit";
import { TemplateRepository } from "../../repositories/template-repository.ts";
import { normalizeContent } from "../documents/content.ts";
import {
	rethrowDuplicateName,
	type TemplateInput,
	toTemplateView,
} from "./template-rules.ts";

export class UpdateDocumentTemplateUseCase {
	readonly #db: ModuleDb;

	constructor(deps: { db: ModuleDb }) {
		this.#db = deps.db;
	}

	async execute(
		ctx: RequestContext,
		id: string,
		data: TemplateInput & { revision: number },
	) {
		assertHuman(ctx, "template.update");
		const { revision, ...changes } = data;
		const content = normalizeContent(changes.content);
		return this.#db
			.run(ctx, async ({ tx, audit }) => {
				const templates = new TemplateRepository(tx);
				const template = await templates.update(id, revision, {
					...changes,
					content,
				});
				if (!template) {
					if (!(await templates.findById(id))) throw notFound("Modelo");
					throw new AppError(
						"conflict",
						"O modelo mudou depois que você abriu. Atualize a tela e confira.",
					);
				}
				await audit({
					action: "template.updated",
					entityType: "template",
					entityId: id,
					summary: "Modelo de documento alterado.",
				});
				return toTemplateView(template);
			})
			.catch(rethrowDuplicateName);
	}
}
