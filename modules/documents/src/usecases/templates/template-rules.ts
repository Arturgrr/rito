import { DatabaseError } from "@rito/db";
import { AppError } from "@rito/module-kit";
import type { DocumentKind } from "../../repositories/document-repository.ts";
import type { TemplateRecord } from "../../repositories/template-repository.ts";

export interface TemplateInput {
	name: string;
	kind: DocumentKind;
	content: string;
}

export interface TemplateView extends TemplateInput {
	id: string;
	revision: number;
	updatedAt: string;
}

export function toTemplateView(row: TemplateRecord): TemplateView {
	return {
		id: row.id,
		name: row.name,
		kind: row.kind,
		content: row.content,
		revision: row.revision,
		updatedAt: row.updatedAt.toISOString(),
	};
}

/** Quem garante o nome único é o índice do banco. */
export function rethrowDuplicateName(error: unknown): never {
	throw error instanceof DatabaseError &&
		error.constraint === "templates_tenant_name_uq"
		? new AppError("conflict", "Já existe um modelo com este nome.")
		: error;
}
