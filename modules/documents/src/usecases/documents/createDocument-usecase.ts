import { agentDraftCreated } from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import { AppError, type RequestContext } from "@rito/module-kit";
import {
	type DocumentKind,
	DocumentRepository,
} from "../../repositories/document-repository.ts";
import { DocumentVersionRepository } from "../../repositories/document-version-repository.ts";
import type { GetDocumentTemplateUseCase } from "../templates/getDocumentTemplate-usecase.ts";
import {
	authorOf,
	hiddenValuesOf,
	linksOf,
	versionAuthor,
} from "./document-rules.ts";
import {
	assertLinks,
	type DocumentLinks,
	type DocumentsDeps,
} from "./links.ts";
import { maskInline } from "./personal-data.ts";
import { toStoredContent } from "./stored-content.ts";

export interface CreateDocumentInput extends Partial<DocumentLinks> {
	title: string;
	kind: DocumentKind;
	content?: string;
	templateId?: string;
}

/** Cria sempre em rascunho. É um dos dois únicos usecases de escrita que aceitam agente de IA. */
export class CreateDocumentUseCase {
	readonly #db: ModuleDb;
	readonly #contracts: DocumentsDeps;
	readonly #getTemplate: GetDocumentTemplateUseCase;

	constructor(deps: {
		db: ModuleDb;
		contracts: DocumentsDeps;
		getTemplate: GetDocumentTemplateUseCase;
	}) {
		this.#db = deps.db;
		this.#contracts = deps.contracts;
		this.#getTemplate = deps.getTemplate;
	}

	async execute(ctx: RequestContext, data: CreateDocumentInput) {
		const author = authorOf(ctx);
		if (data.content !== undefined && data.templateId) {
			throw new AppError(
				"invalid_input",
				"Informe o texto ou o modelo, não os dois.",
			);
		}
		const links = linksOf(data);
		await assertLinks(this.#contracts, ctx, links);
		const template = data.templateId
			? await this.#getTemplate.execute(ctx, data.templateId)
			: null;
		const stored = toStoredContent(
			template?.content ?? data.content ?? "",
			author.kind,
		);
		return this.#db.run(ctx, async ({ tx, publish, audit }) => {
			const id = await new DocumentRepository(tx).create({
				...links,
				tenantId: ctx.tenantId,
				title: data.title,
				agentTitle: maskInline(
					data.title,
					// Se o título é do próprio agente, mascarar mais confirmaria um dado do modelo.
					author.kind === "agent" ? undefined : hiddenValuesOf([stored]),
				),
				kind: data.kind,
				templateId: data.templateId ?? null,
				createdByKind: author.kind,
				createdByUserId: author.userId,
			});
			await new DocumentVersionRepository(tx).create({
				tenantId: ctx.tenantId,
				documentId: id,
				number: 1,
				...stored,
				...versionAuthor(author),
			});
			if (author.kind === "agent") {
				await publish(agentDraftCreated, {
					documentId: id,
					title: data.title,
					caseId: links.caseId,
				});
			}
			await audit({
				action: "document.created",
				entityType: "document",
				entityId: id,
				summary:
					author.kind === "agent"
						? "Rascunho de documento criado por agente de IA."
						: "Documento criado.",
			});
			return { id };
		});
	}
}
