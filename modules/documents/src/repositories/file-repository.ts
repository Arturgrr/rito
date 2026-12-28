import type { Transaction } from "@rito/db";
import {
	and,
	asc,
	desc,
	eq,
	gt,
	isNotNull,
	isNull,
	lte,
	or,
} from "drizzle-orm";
import { files } from "../database/schema/index.ts";
import { matchesText } from "../database/text-search.ts";

export type FileRecord = typeof files.$inferSelect;
export type NewFile = typeof files.$inferInsert;

export interface FileFilter {
	query?: string | undefined;
	caseId?: string | undefined;
	clientId?: string | undefined;
}

export class FileRepository {
	readonly #tx: Transaction;

	constructor(tx: Transaction) {
		this.#tx = tx;
	}

	/** Só o que já chegou ao armazenamento e não foi excluído. */
	async list(
		filter: FileFilter,
		page: { page: number; pageSize: number },
	): Promise<{ rows: FileRecord[]; total: number }> {
		const where = and(
			isAvailable,
			filter.query ? matchesText(files.name, filter.query) : undefined,
			filter.caseId ? eq(files.caseId, filter.caseId) : undefined,
			filter.clientId ? eq(files.clientId, filter.clientId) : undefined,
		);
		const rows = await this.#tx
			.select()
			.from(files)
			.where(where)
			.orderBy(desc(files.id))
			.limit(page.pageSize)
			.offset((page.page - 1) * page.pageSize);
		return { rows, total: await this.#tx.$count(files, where) };
	}

	async findAvailable(id: string): Promise<FileRecord | undefined> {
		const [row] = await this.#tx
			.select()
			.from(files)
			.where(isAvailableFile(id));
		return row;
	}

	/** Nasce pendente, sem `storedAt`. Devolve o id. */
	async createPending(file: Omit<NewFile, "storedAt">): Promise<string> {
		const [row] = await this.#tx
			.insert(files)
			.values(file)
			.returning({ id: files.id });
		if (!row) throw new Error("file insert failed");
		return row.id;
	}

	/** Devolve `undefined` se o arquivo não estava pendente. */
	async markStored(id: string, at: Date): Promise<FileRecord | undefined> {
		const [row] = await this.#tx
			.update(files)
			.set({ storedAt: at })
			.where(isPendingFile(id))
			.returning();
		return row;
	}

	/** Diz se havia o que excluir. */
	async markDeleted(
		id: string,
		deleted: { at: Date; byUserId: string },
	): Promise<boolean> {
		const rows = await this.#tx
			.update(files)
			.set({ deletedAt: deleted.at, deletedByUserId: deleted.byUserId })
			.where(isAvailableFile(id))
			.returning({ id: files.id });
		return rows.length > 0;
	}

	/** Excluído até `deletedUntil` e com bytes guardados, ou pendente desde `pendingUntil` ou antes. */
	async listToPurge(
		limits: { deletedUntil: Date; pendingUntil: Date },
		page: { afterId: string | undefined; limit: number },
	): Promise<Pick<FileRecord, "id" | "storageKey" | "storedAt">[]> {
		return this.#tx
			.select({
				id: files.id,
				storageKey: files.storageKey,
				storedAt: files.storedAt,
			})
			.from(files)
			.where(
				and(
					or(
						and(
							isNull(files.purgedAt),
							lte(files.deletedAt, limits.deletedUntil),
						),
						and(
							isNull(files.storedAt),
							lte(files.createdAt, limits.pendingUntil),
						),
					),
					page.afterId ? gt(files.id, page.afterId) : undefined,
				),
			)
			.orderBy(asc(files.id))
			.limit(page.limit);
	}

	async deletePending(id: string): Promise<void> {
		await this.#tx.delete(files).where(isPendingFile(id));
	}

	/** Diz se marcou agora; `false` se já estava marcado. */
	async markPurged(id: string, at: Date): Promise<boolean> {
		const marked = await this.#tx
			.update(files)
			.set({ purgedAt: at })
			.where(and(eq(files.id, id), isNull(files.purgedAt)))
			.returning({ id: files.id });
		return marked.length > 0;
	}
}

const isAvailable = and(isNotNull(files.storedAt), isNull(files.deletedAt));
const isAvailableFile = (id: string) => and(eq(files.id, id), isAvailable);
const isPendingFile = (id: string) =>
	and(eq(files.id, id), isNull(files.storedAt));
