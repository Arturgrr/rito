import type { DocumentSummary } from "@rito/contracts";
import type { Transaction } from "@rito/db";
import {
	and,
	desc,
	eq,
	exists,
	inArray,
	isNotNull,
	isNull,
	not,
	or,
	type SQL,
	sql,
} from "drizzle-orm";
import {
	documentApprovals,
	documentFilings,
	documents,
	documentVersions,
} from "../database/schema/index.ts";
import { matchesText } from "../database/text-search.ts";

export { DOCUMENT_KINDS, type DocumentKind } from "../database/schema/index.ts";

export type NewDocument = typeof documents.$inferInsert;
/** O documento com a última versão, a aprovação que vale e o protocolo. */
export type DocumentRecord = Awaited<
	ReturnType<typeof selectDocuments>
>[number];

export interface DocumentFilter {
	/**
	 * `null` quando quem lê é uma pessoa. Para agente de IA, os casos que ele pode ver: a lista só traz
	 * documento sem caso ou destes casos, e a busca só olha o título sem dado pessoal.
	 */
	agentCaseIds: readonly string[] | null;
	query?: string | undefined;
	status?: DocumentSummary["status"] | undefined;
	caseId?: string | undefined;
	clientId?: string | undefined;
}

export class DocumentRepository {
	readonly #tx: Transaction;

	constructor(tx: Transaction) {
		this.#tx = tx;
	}

	/** Vale até o fim da transação: aprovar e salvar versão ao mesmo tempo viram uma fila. */
	async lock(id: string): Promise<void> {
		await this.#tx.execute(
			sql`select pg_advisory_xact_lock(hashtextextended(${`documents.document:${id}`}, 0))`,
		);
	}

	async findById(id: string): Promise<DocumentRecord | undefined> {
		const [row] = await selectDocuments(this.#tx, eq(documents.id, id));
		return row;
	}

	async listByCase(caseId: string): Promise<DocumentRecord[]> {
		return selectDocuments(this.#tx, eq(documents.caseId, caseId));
	}

	async list(
		filter: DocumentFilter,
		page: { page: number; pageSize: number },
	): Promise<{ rows: DocumentRecord[]; total: number }> {
		const { agentCaseIds, query, status, caseId, clientId } = filter;
		const title =
			agentCaseIds === null ? documents.title : documents.agentTitle;
		const where = and(
			isNull(documents.deletedAt),
			agentCaseIds === null
				? undefined
				: or(
						isNull(documents.caseId),
						inArray(documents.caseId, [...agentCaseIds]),
					),
			query ? matchesText(title, query) : undefined,
			caseId ? eq(documents.caseId, caseId) : undefined,
			clientId ? eq(documents.clientId, clientId) : undefined,
			status ? hasStatus(this.#tx, status) : undefined,
		);
		const rows = await selectDocuments(this.#tx, where)
			.limit(page.pageSize)
			.offset((page.page - 1) * page.pageSize);
		return { rows, total: await this.#tx.$count(documents, where) };
	}

	/** Casos que têm algum documento. */
	async listCaseIds(): Promise<string[]> {
		const linked = await this.#tx
			.selectDistinct({ caseId: documents.caseId })
			.from(documents)
			.where(isNotNull(documents.caseId));
		return linked.flatMap(({ caseId }) => (caseId ? [caseId] : []));
	}

	/** Devolve o id do documento criado. */
	async create(document: NewDocument): Promise<string> {
		const [row] = await this.#tx
			.insert(documents)
			.values(document)
			.returning({ id: documents.id });
		if (!row) throw new Error("document insert failed");
		return row.id;
	}

	/**
	 * Só altera se a revisão gravada for a que a pessoa informou e também a que foi conferida antes da
	 * transação. Diz se alterou.
	 */
	async updateDetails(
		id: string,
		revision: { informed: number; checked: number },
		patch: Partial<NewDocument>,
	): Promise<boolean> {
		const updated = await this.#tx
			.update(documents)
			.set({ ...patch, revision: revision.informed + 1 })
			.where(
				and(
					eq(documents.id, id),
					eq(documents.revision, revision.informed),
					eq(documents.revision, revision.checked),
				),
			)
			.returning({ id: documents.id });
		return updated.length > 0;
	}

	async updateAgentTitle(id: string, agentTitle: string): Promise<void> {
		await this.#tx
			.update(documents)
			.set({ agentTitle })
			.where(eq(documents.id, id));
	}

	async markDeleted(id: string, at: Date): Promise<void> {
		await this.#tx
			.update(documents)
			.set({ deletedAt: at })
			.where(eq(documents.id, id));
	}
}

const isActiveApproval = and(
	eq(documentApprovals.documentId, documents.id),
	isNull(documentApprovals.revokedAt),
);

function hasStatus(
	tx: Transaction,
	status: DocumentSummary["status"],
): SQL | undefined {
	const approved = exists(
		tx
			.select({ id: documentApprovals.id })
			.from(documentApprovals)
			.where(isActiveApproval),
	);
	const filed = exists(
		tx
			.select({ id: documentFilings.id })
			.from(documentFilings)
			.where(eq(documentFilings.documentId, documents.id)),
	);
	if (status === "filed") return filed;
	return status === "approved" ? and(approved, not(filed)) : not(approved);
}

function selectDocuments(tx: Transaction, where: SQL | undefined) {
	const changedAt =
		sql`greatest(${documents.updatedAt}, ${documentVersions.createdAt}, ${documentApprovals.updatedAt}, ${documentFilings.updatedAt})`.mapWith(
			documents.updatedAt,
		);
	return tx
		.select({
			document: documents,
			version: documentVersions,
			approval: documentApprovals,
			filing: documentFilings,
			changedAt,
		})
		.from(documents)
		.innerJoin(
			documentVersions,
			and(
				eq(documentVersions.documentId, documents.id),
				eq(
					documentVersions.number,
					sql`(select max(v.number) from ${documentVersions} v where v.document_id = ${documents.id})`,
				),
			),
		)
		.leftJoin(documentApprovals, isActiveApproval)
		.leftJoin(documentFilings, eq(documentFilings.documentId, documents.id))
		.where(and(isNull(documents.deletedAt), where))
		.orderBy(desc(changedAt), desc(documents.id));
}
