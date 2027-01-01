import type { Transaction } from "@rito/db";
import { and, asc, eq, isNull } from "drizzle-orm";
import { templates } from "../database/schema/index.ts";

export type TemplateRecord = typeof templates.$inferSelect;
export type NewTemplate = typeof templates.$inferInsert;

/** Modelo arquivado não existe para nenhuma destas consultas. */
export class TemplateRepository {
	readonly #tx: Transaction;

	constructor(tx: Transaction) {
		this.#tx = tx;
	}

	async list(): Promise<Pick<TemplateRecord, "id" | "name" | "kind">[]> {
		return this.#tx
			.select({
				id: templates.id,
				name: templates.name,
				kind: templates.kind,
			})
			.from(templates)
			.where(isNull(templates.archivedAt))
			.orderBy(asc(templates.name));
	}

	async findById(id: string): Promise<TemplateRecord | undefined> {
		const [row] = await this.#tx.select().from(templates).where(isActive(id));
		return row;
	}

	async create(template: NewTemplate): Promise<TemplateRecord> {
		const [row] = await this.#tx.insert(templates).values(template).returning();
		if (!row) throw new Error("template insert failed");
		return row;
	}

	/** Devolve `undefined` se o modelo não existe ou já está em outra revisão. */
	async update(
		id: string,
		revision: number,
		patch: Partial<NewTemplate>,
	): Promise<TemplateRecord | undefined> {
		const [row] = await this.#tx
			.update(templates)
			.set({ ...patch, revision: revision + 1 })
			.where(and(isActive(id), eq(templates.revision, revision)))
			.returning();
		return row;
	}

	/** Diz se havia o que arquivar. */
	async archive(id: string, at: Date): Promise<boolean> {
		const rows = await this.#tx
			.update(templates)
			.set({ archivedAt: at })
			.where(isActive(id))
			.returning({ id: templates.id });
		return rows.length > 0;
	}
}

const isActive = (id: string) =>
	and(eq(templates.id, id), isNull(templates.archivedAt));
