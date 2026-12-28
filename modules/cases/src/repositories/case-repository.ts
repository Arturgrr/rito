import type { Transaction } from "@rito/db";
import type { RequestContext } from "@rito/module-kit";
import {
	and,
	asc,
	desc,
	eq,
	exists,
	inArray,
	ne,
	not,
	notInArray,
	or,
	type SQL,
	sql,
} from "drizzle-orm";
import { alias, QueryBuilder, unionAll } from "drizzle-orm/pg-core";
import {
	caseClients,
	cases,
	movements,
	notes,
	proceedings,
} from "../database/schema/index.ts";

export type CaseRecord = typeof cases.$inferSelect;
export type NewCase = typeof cases.$inferInsert;

export interface LoadedCase {
	row: CaseRecord;
	clientIds: string[];
	proceedings: (typeof proceedings.$inferSelect)[];
	/** Agentes de IA enxergam este caso. */
	visibleToAgents: boolean;
}

/** Acha o caso que atender a qualquer um dos três. */
export interface CaseSearch {
	/** Cada palavra precisa aparecer no título ou na parte contrária. Vazio não acha nenhum caso. */
	words: readonly string[];
	/** Pedaço do número de um processo do caso, sem pontuação. */
	cnjDigits?: string | undefined;
	clientIds: readonly string[];
}

export interface CaseFilter {
	search?: CaseSearch | undefined;
	status?: CaseRecord["status"] | undefined;
	area?: CaseRecord["area"] | undefined;
	clientId?: string | undefined;
}

const NO_LIMIT = { limit: Number.MAX_SAFE_INTEGER, offset: 0 };

/** Só mostra o que `viewer` pode ver: para um agente de IA, caso escondido é como se não existisse. */
export class CaseRepository {
	readonly #tx: Transaction;
	readonly #viewer: RequestContext;

	constructor(tx: Transaction, viewer: RequestContext) {
		this.#tx = tx;
		this.#viewer = viewer;
	}

	async findById(id: string): Promise<LoadedCase | undefined> {
		const [found] = await this.#load(eq(cases.id, id));
		return found;
	}

	async findByIds(ids: readonly string[]): Promise<LoadedCase[]> {
		return this.#load(inArray(cases.id, [...ids]));
	}

	async findByClient(clientId: string): Promise<LoadedCase[]> {
		return this.#load(ofClients([clientId]));
	}

	async search(search: CaseSearch, limit: number): Promise<LoadedCase[]> {
		return this.#load(matches(search), { limit, offset: 0 });
	}

	async list(
		filter: CaseFilter,
		page: { page: number; pageSize: number },
	): Promise<{ loaded: LoadedCase[]; total: number }> {
		const where = and(
			filter.search && matches(filter.search),
			filter.status && eq(cases.status, filter.status),
			filter.area && eq(cases.area, filter.area),
			filter.clientId ? ofClients([filter.clientId]) : undefined,
		);
		return {
			loaded: await this.#load(where, {
				limit: page.pageSize,
				offset: (page.page - 1) * page.pageSize,
			}),
			total: await this.#tx.$count(cases, this.#visible(where)),
		};
	}

	/**
	 * Trava o caso até o fim da transação. Liberar para agentes e marcar segredo de justiça passam os dois
	 * por aqui: um não pode desfazer o outro sem ver.
	 */
	async lock(id: string): Promise<CaseRecord | undefined> {
		const [row] = await this.#tx
			.select()
			.from(cases)
			.where(this.#visible(eq(cases.id, id)))
			.for("no key update");
		return row;
	}

	async create(data: NewCase): Promise<CaseRecord> {
		const [row] = await this.#tx.insert(cases).values(data).returning();
		if (!row) throw new Error("case insert returned nothing");
		return row;
	}

	async update(id: string, patch: Partial<NewCase>): Promise<void> {
		await this.#tx.update(cases).set(patch).where(eq(cases.id, id));
	}

	/** Devolve `undefined` se o caso não existe ou já está encerrado. */
	async close(id: string, at: Date): Promise<CaseRecord | undefined> {
		const [row] = await this.#tx
			.update(cases)
			.set({ status: "closed", closedAt: at })
			.where(and(eq(cases.id, id), ne(cases.status, "closed")))
			.returning();
		return row;
	}

	/** Devolve `undefined` se o caso não existe ou não está encerrado. */
	async reopen(id: string): Promise<CaseRecord | undefined> {
		const [row] = await this.#tx
			.update(cases)
			.set({ status: "active", closedAt: null })
			.where(and(eq(cases.id, id), eq(cases.status, "closed")))
			.returning();
		return row;
	}

	/** Cliente que já está no caso não entra de novo. */
	async linkClients(
		caseId: string,
		clientIds: readonly string[],
	): Promise<void> {
		if (clientIds.length === 0) return;
		await this.#tx
			.insert(caseClients)
			.values(
				clientIds.map((clientId) => ({
					tenantId: this.#viewer.tenantId,
					caseId,
					clientId,
				})),
			)
			.onConflictDoNothing();
	}

	async unlinkClientsExcept(
		caseId: string,
		clientIds: readonly string[],
	): Promise<void> {
		await this.#tx
			.delete(caseClients)
			.where(
				and(
					eq(caseClients.caseId, caseId),
					notInArray(caseClients.clientId, [...clientIds]),
				),
			);
	}

	/** Ids de anotações e andamentos juntos, do mais novo para o mais antigo. Confira o caso antes. */
	async listTimelineIds(
		caseId: string,
		page: { page: number; pageSize: number },
	): Promise<string[]> {
		const index = await unionAll(
			this.#tx
				.select({ id: notes.id, at: notes.createdAt })
				.from(notes)
				.where(eq(notes.caseId, caseId)),
			this.#tx
				.select({ id: movements.id, at: movements.occurredAt })
				.from(movements)
				.where(this.#movementOf(caseId)),
		)
			.orderBy(sql`2 desc, 1 desc`)
			.limit(page.pageSize)
			.offset((page.page - 1) * page.pageSize);
		return index.map((entry) => entry.id);
	}

	/** Confira o caso antes. */
	async countTimeline(caseId: string): Promise<number> {
		return (
			(await this.#tx.$count(notes, eq(notes.caseId, caseId))) +
			(await this.#tx.$count(movements, this.#movementOf(caseId)))
		);
	}

	#movementOf(caseId: string): SQL {
		return inArray(
			movements.proceedingId,
			this.#tx
				.select({ id: proceedings.id })
				.from(proceedings)
				.where(eq(proceedings.caseId, caseId)),
		);
	}

	#visible(where: SQL | undefined): SQL | undefined {
		return and(where, visibleTo(this.#viewer));
	}

	async #load(
		where: SQL | undefined,
		page: { limit: number; offset: number } = NO_LIMIT,
	): Promise<LoadedCase[]> {
		const rows = await this.#tx
			.select()
			.from(cases)
			.where(this.#visible(where))
			.orderBy(desc(cases.updatedAt), desc(cases.id))
			.limit(page.limit)
			.offset(page.offset);
		if (rows.length === 0) return [];
		const ids = rows.map((row) => row.id);
		const links = await this.#tx
			.select({ caseId: caseClients.caseId, clientId: caseClients.clientId })
			.from(caseClients)
			.where(inArray(caseClients.caseId, ids))
			.orderBy(asc(caseClients.id));
		const found = await this.#tx
			.select()
			.from(proceedings)
			.where(inArray(proceedings.caseId, ids))
			.orderBy(asc(proceedings.id));
		return (
			rows
				.map((row) => {
					const ofCase = found.filter((item) => item.caseId === row.id);
					return {
						row,
						clientIds: links
							.filter((link) => link.caseId === row.id)
							.map((link) => link.clientId),
						proceedings: ofCase,
						visibleToAgents: isVisibleToAgents(row.agentAccess, ofCase),
					};
				})
				// O processo pode ter virado sigiloso entre a consulta do caso e a dos processos.
				.filter(
					(item) => this.#viewer.actor.kind !== "agent" || item.visibleToAgents,
				)
		);
	}
}

/** Caso com qualquer processo em segredo só aparece para agente se uma pessoa liberou. */
function isVisibleToAgents(
	agentAccess: CaseRecord["agentAccess"],
	ofCase: readonly { sealed: boolean }[],
): boolean {
	if (agentAccess === "default") return !ofCase.some(({ sealed }) => sealed);
	return agentAccess === "released";
}

/**
 * A mesma regra em SQL. TODA consulta que parte de `cases` leva esta condição; as outras tabelas
 * (processo, andamento, anotação) só são lidas por junção com ela ou depois de conferir o caso.
 */
export function visibleTo(viewer: RequestContext): SQL | undefined {
	if (viewer.actor.kind !== "agent") return undefined;
	const sealedProceeding = alias(proceedings, "sealed_proceeding");
	const hasSealed = exists(
		new QueryBuilder()
			.select({ one: sql`1` })
			.from(sealedProceeding)
			.where(
				and(
					eq(sealedProceeding.caseId, cases.id),
					eq(sealedProceeding.sealed, true),
				),
			),
	);
	return or(
		eq(cases.agentAccess, "released"),
		and(eq(cases.agentAccess, "default"), not(hasSealed)),
	);
}

function matches({ words, cnjDigits, clientIds }: CaseSearch): SQL | undefined {
	if (words.length === 0) return sql`false`;
	return or(
		and(
			...words.map((word) => sql`position(${word} in ${cases.searchText}) > 0`),
		),
		cnjDigits
			? sql`exists (select 1 from ${proceedings} where ${proceedings.caseId} = ${cases.id} and position(${cnjDigits} in ${proceedings.cnjNumber}) > 0)`
			: undefined,
		clientIds.length > 0 ? ofClients(clientIds) : undefined,
	);
}

const ofClients = (clientIds: readonly string[]) =>
	inArray(
		cases.id,
		sql`(select ${caseClients.caseId} from ${caseClients} where ${inArray(caseClients.clientId, [...clientIds])})`,
	);
