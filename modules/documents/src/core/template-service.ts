import type { ModuleDb } from "@rito/db";
import {
	AppError,
	assertHuman,
	notFound,
	type RequestContext,
} from "@rito/module-kit";
import { and, asc, eq, isNull } from "drizzle-orm";
import { type DocumentKind, templates } from "../persistence/schema.ts";
import { normalizeContent } from "./content.ts";
import { DatabaseError, withPrivateErrors } from "./private-errors.ts";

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

export type TemplateService = ReturnType<typeof createTemplateService>;

/** Modelos são do escritório: agente de IA lê, só pessoa cria, altera ou arquiva. */
export function createTemplateService(input: { db: ModuleDb }) {
	const run: ModuleDb["run"] = async (ctx, work) => {
		try {
			return await withPrivateErrors(input.db)(ctx, work);
		} catch (error) {
			if (
				error instanceof DatabaseError &&
				error.constraint === "templates_tenant_name_uq"
			) {
				throw new AppError("conflict", "Já existe um modelo com este nome.");
			}
			throw error;
		}
	};
	const isActive = (id: string) =>
		and(eq(templates.id, id), isNull(templates.archivedAt));

	return {
		async list(ctx: RequestContext) {
			return run(ctx, ({ tx }) =>
				tx
					.select({
						id: templates.id,
						name: templates.name,
						kind: templates.kind,
					})
					.from(templates)
					.where(isNull(templates.archivedAt))
					.orderBy(asc(templates.name))
					.limit(500),
			);
		},

		async get(ctx: RequestContext, id: string): Promise<TemplateView> {
			const [row] = await run(ctx, ({ tx }) =>
				tx.select().from(templates).where(isActive(id)),
			);
			if (!row) throw notFound("Modelo");
			return toView(row);
		},

		async create(ctx: RequestContext, data: TemplateInput) {
			assertHuman(ctx, "template.create");
			const content = normalizeContent(data.content);
			return run(ctx, async ({ tx, audit }) => {
				const [row] = await tx
					.insert(templates)
					.values({ ...data, content, tenantId: ctx.tenantId })
					.returning();
				if (!row) throw new Error("template insert failed");
				await audit({
					action: "template.created",
					entityType: "template",
					entityId: row.id,
					summary: "Modelo de documento criado.",
				});
				return toView(row);
			});
		},

		async update(
			ctx: RequestContext,
			id: string,
			data: TemplateInput & { revision: number },
		) {
			assertHuman(ctx, "template.update");
			const { revision, ...changes } = data;
			const content = normalizeContent(changes.content);
			return run(ctx, async ({ tx, audit }) => {
				const [row] = await tx
					.update(templates)
					.set({ ...changes, content, revision: revision + 1 })
					.where(and(isActive(id), eq(templates.revision, revision)))
					.returning();
				if (!row) {
					const found = await tx
						.select({ id: templates.id })
						.from(templates)
						.where(isActive(id));
					if (found.length === 0) throw notFound("Modelo");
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
				return toView(row);
			});
		},

		async archive(ctx: RequestContext, id: string) {
			assertHuman(ctx, "template.archive");
			await run(ctx, async ({ tx, audit }) => {
				const rows = await tx
					.update(templates)
					.set({ archivedAt: new Date() })
					.where(isActive(id))
					.returning({ id: templates.id });
				if (rows.length === 0) throw notFound("Modelo");
				await audit({
					action: "template.archived",
					entityType: "template",
					entityId: id,
					summary: "Modelo de documento arquivado.",
				});
			});
		},
	};
}

function toView(row: typeof templates.$inferSelect): TemplateView {
	return {
		id: row.id,
		name: row.name,
		kind: row.kind,
		content: row.content,
		revision: row.revision,
		updatedAt: row.updatedAt.toISOString(),
	};
}
