import type { CaseSummary } from "@rito/contracts";
import type { Transaction } from "@rito/db";
import { type CivilDate, today } from "@rito/module-kit";
import {
	and,
	asc,
	count,
	desc,
	eq,
	getColumns,
	gte,
	inArray,
	isNotNull,
	isNull,
	lt,
	lte,
	ne,
	or,
	type SQL,
	sql,
} from "drizzle-orm";
import { deadlines, noticeStates, tasks } from "../database/schema/index.ts";

export type {
	StoredCalculation,
	StoredTerm,
} from "../database/schema/index.ts";
export type DeadlineRecord = typeof deadlines.$inferSelect;
export type NewDeadlineRecord = typeof deadlines.$inferInsert;
export type DeadlineStatus = DeadlineRecord["status"];

/** Casos que quem pediu pode ver. Pessoa vê todos. */
export type Visible = readonly CaseSummary[] | "all";

/** `readable` falso: o agente sabe que o prazo existe e quando vence, e nada mais. */
export type ReadableDeadline = DeadlineRecord & { readable: boolean };

export const PENDING: DeadlineStatus[] = ["proposed", "open"];

export interface DeadlineFilter {
	status?: DeadlineStatus[] | undefined;
	caseId?: string | undefined;
	noticeId?: string | undefined;
	from?: CivilDate | undefined;
	to?: CivilDate | undefined;
	/** Vencidos e ainda não resolvidos. */
	overdue?: boolean | undefined;
	/** Só as publicações para ler, ou só o resto. */
	needsReading?: boolean | undefined;
}

/** `rescue`: confirmados, e depois as propostas mais recentes, que ainda podem ser salvas. */
export type DeadlineOrder = "earliest" | "rescue" | "newest";
const ORDERS: Record<DeadlineOrder, SQL[]> = {
	earliest: [asc(deadlines.earliestOn), asc(deadlines.id)],
	rescue: [
		sql`${deadlines.status} = 'proposed'`,
		sql`case when ${deadlines.status} = 'proposed' then null else ${deadlines.earliestOn} end`,
		desc(deadlines.earliestOn),
		desc(deadlines.id),
	],
	newest: [
		sql`${deadlines.noticeAvailableOn} desc nulls last`,
		desc(deadlines.id),
	],
};

/** Quais prazos conferir com o módulo de casos. */
export type DeadlineSelection =
	| { pending: true }
	| { deadlineId: string }
	| { noticeId: string }
	| { cnjNumber: string };

export class DeadlineRepository {
	readonly #tx: Transaction;

	constructor(tx: Transaction) {
		this.#tx = tx;
	}

	/** Sem conferir sigilo: só para quem acabou de gravar o prazo ou é pessoa. */
	async findById(id: string): Promise<DeadlineRecord | undefined> {
		const [row] = await this.#tx
			.select()
			.from(deadlines)
			.where(eq(deadlines.id, id));
		return row;
	}

	async findVisible(
		id: string,
		visible: Visible,
	): Promise<ReadableDeadline | undefined> {
		const [row] = await this.#tx
			.select(columnsFor(visible))
			.from(deadlines)
			.where(and(eq(deadlines.id, id), deadlineVisibility(visible)));
		return row;
	}

	/** Caso de um prazo, se quem pediu pode ler o conteúdo dele. */
	async findReadableCase(
		id: string,
		visible: Visible,
	): Promise<{ caseId: string | null } | undefined> {
		const [row] = await this.#tx
			.select({ caseId: deadlines.caseId })
			.from(deadlines)
			.where(and(eq(deadlines.id, id), readableDeadline(visible)));
		return row;
	}

	/** Devolve `undefined` se o prazo mudou desde a leitura. */
	async lockVersion(
		id: string,
		version: number,
	): Promise<DeadlineRecord | undefined> {
		const [row] = await this.#tx
			.select()
			.from(deadlines)
			.where(and(eq(deadlines.id, id), eq(deadlines.version, version)))
			.for("update");
		return row;
	}

	async list(
		filter: DeadlineFilter,
		visible: Visible,
		order: DeadlineOrder,
		page: { page: number; pageSize: number },
	): Promise<{ rows: ReadableDeadline[]; total: number }> {
		const where = matches(filter, visible);
		const [counted] = await this.#tx
			.select({ total: count() })
			.from(deadlines)
			.where(where);
		const rows = await this.#tx
			.select(columnsFor(visible))
			.from(deadlines)
			.where(where)
			.orderBy(...ORDERS[order])
			.limit(page.pageSize)
			.offset((page.page - 1) * page.pageSize);
		return { rows, total: counted?.total ?? 0 };
	}

	/** Todos os que atendem ao filtro, sem paginar, do que vence antes para o que vence depois. */
	async listAll(
		filter: DeadlineFilter,
		visible: Visible,
	): Promise<ReadableDeadline[]> {
		return this.#tx
			.select(columnsFor(visible))
			.from(deadlines)
			.where(matches(filter, visible))
			.orderBy(...ORDERS.earliest);
	}

	/** Outros prazos da mesma publicação, da original ou das republicações dela. */
	async listRelated(
		{
			id,
			noticeId,
			republicationOf,
		}: Pick<DeadlineRecord, "id" | "noticeId" | "republicationOf">,
		visible: Visible,
	): Promise<ReadableDeadline[]> {
		const links = or(
			noticeId ? eq(deadlines.noticeId, noticeId) : undefined,
			republicationOf ? eq(deadlines.noticeId, republicationOf) : undefined,
			noticeId ? eq(deadlines.republicationOf, noticeId) : undefined,
		);
		if (!links) return [];
		return this.#tx
			.select(columnsFor(visible))
			.from(deadlines)
			.where(and(ne(deadlines.id, id), links, deadlineVisibility(visible)))
			.orderBy(...ORDERS.earliest)
			.limit(50);
	}

	/** Casos citados em prazo ou tarefa, para perguntar ao módulo de casos quais o agente pode ver. */
	async listCitedCaseIds(): Promise<string[]> {
		const rows = await this.#tx
			.select({ caseId: sql<string>`${deadlines.caseId}`.as("case_id") })
			.from(deadlines)
			.where(isNotNull(deadlines.caseId))
			.union(
				this.#tx
					.select({ caseId: sql<string>`${tasks.caseId}`.as("case_id") })
					.from(tasks)
					.where(isNotNull(tasks.caseId)),
			);
		return rows.map((row) => row.caseId);
	}

	/** Um dos prazos que o Rito propôs a partir da publicação, para o da pessoa seguir o mesmo processo. */
	async findProposedFromNotice(
		noticeId: string,
	): Promise<
		Pick<DeadlineRecord, "caseId" | "cnjNumber" | "courtCode"> | undefined
	> {
		const [row] = await this.#tx
			.select({
				caseId: deadlines.caseId,
				cnjNumber: deadlines.cnjNumber,
				courtCode: deadlines.courtCode,
			})
			.from(deadlines)
			.where(
				and(
					eq(deadlines.noticeId, noticeId),
					eq(deadlines.createdByKind, "system"),
				),
			)
			.limit(1);
		return row;
	}

	/** Se a última conta deste processo na publicação foi feita como penal. Nulo se não há conta. */
	async findLastKnownArea(notice: {
		noticeId: string;
		cnjNumber: string | null;
	}): Promise<boolean | null> {
		const [last] = await this.#tx
			.select({
				criminal: sql<boolean>`(${deadlines.calculation} ->> 'criminalCase')::boolean`,
			})
			.from(deadlines)
			.where(
				and(
					eq(deadlines.noticeId, notice.noticeId),
					sql`${deadlines.cnjNumber} is not distinct from ${notice.cnjNumber}`,
					isNotNull(sql`${deadlines.calculation} ->> 'criminalCase'`),
				),
			)
			.orderBy(desc(deadlines.updatedAt))
			.limit(1);
		return last?.criminal ?? null;
	}

	/** Prazos que vieram de um processo ou publicação, com a última ligação conhecida da publicação. */
	async listWithNoticeLink(selection: DeadlineSelection) {
		return this.#tx
			.select({
				row: getColumns(deadlines),
				linkedAt: noticeStates.linkedAt,
				linkedCaseId: noticeStates.linkedCaseId,
				linkedByPerson: noticeStates.linkedByPerson,
			})
			.from(deadlines)
			.leftJoin(noticeStates, eq(noticeStates.noticeId, deadlines.noticeId))
			.where(
				and(
					selected(selection),
					or(isNotNull(deadlines.noticeId), isNotNull(deadlines.cnjNumber)),
				),
			)
			.orderBy(deadlines.id);
	}

	async lockByNotice(noticeId: string): Promise<DeadlineRecord[]> {
		return this.#tx
			.select()
			.from(deadlines)
			.where(eq(deadlines.noticeId, noticeId))
			.orderBy(asc(deadlines.id))
			.for("update");
	}

	/** Só o que ninguém confirmou ainda. */
	async lockProposedByNotice(
		noticeId: string,
		options: { onlyReadings: boolean },
	): Promise<DeadlineRecord[]> {
		return this.#tx
			.select()
			.from(deadlines)
			.where(
				and(
					eq(deadlines.noticeId, noticeId),
					eq(deadlines.status, "proposed"),
					options.onlyReadings ? eq(deadlines.needsReading, true) : undefined,
				),
			)
			.orderBy(asc(deadlines.id))
			.for("update");
	}

	/** Propostos e em aberto cuja data veio de uma conta. */
	async lockPendingCalculated(): Promise<DeadlineRecord[]> {
		return this.#tx
			.select()
			.from(deadlines)
			.where(
				and(
					inArray(deadlines.status, PENDING),
					isNotNull(deadlines.calculation),
				),
			)
			.orderBy(asc(deadlines.id))
			.for("update");
	}

	async create(deadline: NewDeadlineRecord): Promise<DeadlineRecord> {
		const [row] = await this.#tx.insert(deadlines).values(deadline).returning();
		if (!row) throw new Error("deadline insert failed");
		return row;
	}

	/** Só para prazo já travado nesta transação. */
	async update(
		id: string,
		patch: Partial<NewDeadlineRecord>,
	): Promise<DeadlineRecord> {
		const [row] = await this.#tx
			.update(deadlines)
			.set(patch)
			.where(eq(deadlines.id, id))
			.returning();
		if (!row) throw new Error("deadline update failed");
		return row;
	}

	/** Devolve `undefined` se o prazo já não está na versão e em um dos estados esperados. */
	async updateIfUnchanged(
		id: string,
		expected: { version: number; status: DeadlineStatus[] },
		patch: Partial<NewDeadlineRecord>,
	): Promise<DeadlineRecord | undefined> {
		const [row] = await this.#tx
			.update(deadlines)
			.set({ ...patch, version: expected.version + 1 })
			.where(
				and(
					eq(deadlines.id, id),
					eq(deadlines.version, expected.version),
					inArray(deadlines.status, expected.status),
				),
			)
			.returning();
		return row;
	}

	async setSecretByNotice(noticeId: string, secret: boolean): Promise<void> {
		await this.#tx
			.update(deadlines)
			.set({ secret })
			.where(eq(deadlines.noticeId, noticeId));
	}
}

const columnsFor = (visible: Visible) => ({
	...getColumns(deadlines),
	readable: readableDeadline(visible).as("readable"),
});

function selected(selection: DeadlineSelection): SQL {
	if ("deadlineId" in selection) return eq(deadlines.id, selection.deadlineId);
	if ("noticeId" in selection) {
		return eq(deadlines.noticeId, selection.noticeId);
	}
	if ("cnjNumber" in selection) {
		return eq(deadlines.cnjNumber, selection.cnjNumber);
	}
	return inArray(deadlines.status, PENDING);
}

function matches(filter: DeadlineFilter, visible: Visible): SQL | undefined {
	return and(
		deadlineVisibility(visible),
		// Achar pelo caso ou pela publicação já contaria de qual processo é o prazo reservado.
		filter.caseId || filter.noticeId ? readableDeadline(visible) : undefined,
		filter.status?.length
			? inArray(deadlines.status, filter.status)
			: undefined,
		filter.caseId ? eq(deadlines.caseId, filter.caseId) : undefined,
		filter.noticeId ? eq(deadlines.noticeId, filter.noticeId) : undefined,
		filter.from ? gte(deadlines.earliestOn, filter.from) : undefined,
		filter.to ? lte(deadlines.earliestOn, filter.to) : undefined,
		filter.overdue
			? and(
					inArray(deadlines.status, PENDING),
					lt(deadlines.earliestOn, today()),
				)
			: undefined,
		filter.needsReading === undefined
			? undefined
			: eq(deadlines.needsReading, filter.needsReading),
	);
}

function deadlineVisibility(visible: Visible): SQL | undefined {
	if (visible === "all") return undefined;
	return or(
		isNull(deadlines.caseId),
		inArray(
			deadlines.caseId,
			visible.map((item) => item.id),
		),
	);
}

/**
 * O agente pode ler o conteúdo do prazo, e não só que ele existe e quando vence? Exige que:
 * - a publicação tenha caso: sem ele, ninguém disse se o processo é sigiloso;
 * - o processo ainda esteja nesse caso: ele pode ter acabado de ir para um sigiloso, e o aviso da mudança
 *   ainda não chegou aqui;
 * - publicação secreta seja de processo marcado como sigiloso. Como `cases` só mostra caso sigiloso ao
 *   agente depois de uma pessoa liberar, o caso aparecer aqui prova a liberação.
 */
export function readableDeadline(visible: Visible): SQL<boolean> {
	if (visible === "all") return sql<boolean>`true`;
	const place = sql<string>`${deadlines.caseId}::text || ':' || ${deadlines.cnjNumber}`;
	const places = (onlySealed: boolean) =>
		visible.flatMap((item) =>
			item.proceedings
				.filter(({ sealed }) => sealed || !onlySealed)
				.map(({ cnjNumber }) => `${item.id}:${cnjNumber}`),
		);
	const inCase = (ids: string[]) =>
		and(isNull(deadlines.cnjNumber), inArray(deadlines.caseId, ids));
	const open = or(
		and(isNull(deadlines.caseId), isNull(deadlines.noticeId)),
		inCase(visible.map((item) => item.id)),
		inArray(place, places(false)),
	);
	const released = or(
		inCase(
			visible
				.filter((item) => item.proceedings.some(({ sealed }) => sealed))
				.map((item) => item.id),
		),
		inArray(place, places(true)),
	);
	return sql<boolean>`coalesce(case when ${deadlines.secret} then ${released} else ${open} end, false)`;
}
