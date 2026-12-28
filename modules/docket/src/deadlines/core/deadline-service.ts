import {
	type CaseSummary,
	type CasesApi,
	type DeadlineSummary,
	type DeadlinesApi,
	deadlineCompleted,
	deadlineConfirmed,
	deadlineProposed,
} from "@rito/contracts";
import type { ModuleDb, Transaction, UnitOfWork } from "@rito/db";
import {
	AppError,
	actorUserId,
	addDays,
	assertHuman,
	type CivilDate,
	type Logger,
	notFound,
	type RequestContext,
	today,
} from "@rito/module-kit";
import {
	and,
	asc,
	count,
	desc,
	eq,
	getColumns,
	gte,
	inArray,
	lt,
	lte,
	ne,
	or,
	type SQL,
	sql,
} from "drizzle-orm";
import {
	deadlineHistory,
	deadlines,
	type StoredCalculation,
} from "../../database/schema/index.ts";
import {
	type Alternative,
	type CalculationInput,
	calculate,
	calculationInput,
	publicationDate,
} from "./calculate.ts";
import type { SyncCases } from "./case-sync.ts";
import { loadClosures } from "./closure-store.ts";
import {
	changesBetween,
	type DeadlineRow,
	eventOf,
	moveTasks,
	publishChange,
} from "./deadline-changes.ts";
import { lockNotice } from "./notice-changes.ts";
import {
	calculateUnsure,
	earlierNow,
	hasOpenCounting,
	isReplaced,
	retitle,
} from "./notice-term.ts";
import { formatDate, nameOf, withoutDateWarnings } from "./text.ts";
import {
	agentVisibleCases,
	citedCases,
	deadlineVisibility,
	readableDeadline,
	textFor,
	type Visible,
} from "./visibility.ts";

type Status = DeadlineRow["status"];

export interface DeadlineFilter {
	status?: Status[] | undefined;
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
type Order = "earliest" | "rescue" | "newest";
const ORDERS: Record<Order, SQL[]> = {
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

/**
 * De onde veio o vencimento. `calculated`: conta de dias, que está em `calculation`. `hours`: prazo em
 * horas; só o dia mais cedo. `provisional`: sem prazo claro, só para a publicação não passar em branco.
 * `notice`: a data está escrita na publicação, ou é contada para trás de um ato. `typed`: digitada.
 */
export const dateBasis = [
	"calculated",
	"hours",
	"provisional",
	"notice",
	"typed",
] as const;
export type DateBasis = (typeof dateBasis)[number];

export interface DeadlineView {
	id: string;
	title: string;
	notes: string | null;
	status: Status;
	dueOn: CivilDate;
	/** A mais cedo das datas possíveis enquanto ninguém confirma; depois, igual a `dueOn`. */
	earliestOn: CivilDate;
	/** Publicação sem prazo claro, com data provisória, que ninguém leu ainda. */
	needsReading: boolean;
	computedDueOn: CivilDate | null;
	overdue: boolean;
	warnings: string[];
	basis: DateBasis;
	/** Nulo se a data não veio de conta. */
	officialCalendar: boolean | null;
	/** A outra data possível, quando a regra depende do caso (úteis ou corridos, recesso). */
	alternative: Alternative | null;
	excerpt: string | null;
	caseId: string | null;
	caseTitle: string | null;
	noticeId: string | null;
	/** Da publicação; em prazo criado à mão, do processo do caso, quando ele só tem um. */
	cnjNumber: string | null;
	courtCode: string | null;
	createdByKind: "user" | "agent" | "system";
	createdByUserId: string | null;
	confirmedAt: string | null;
	closedAt: string | null;
	closingNote: string | null;
	version: number;
	createdAt: string;
}

export interface DateChoice {
	/** Data escolhida pela pessoa. Sem ela, vale a calculada. */
	dueOn?: CivilDate | undefined;
	calculation?: CalculationInput | undefined;
}

export interface NewDeadline extends DateChoice {
	title: string;
	notes: string | null;
	caseId: string | null;
	/** Publicação que a pessoa estava lendo. */
	noticeId?: string | null | undefined;
}

/** `readable` falso: o agente sabe que o prazo existe e quando vence, e nada mais. */
type ReadRow = DeadlineRow & { readable: boolean };
const columnsFor = (visible: Visible) => ({
	...getColumns(deadlines),
	readable: readableDeadline(visible).as("readable"),
});
/** Linha que quem pediu acabou de gravar: pessoa, ou agente em caso que ele já podia ver. */
const own = (row: DeadlineRow): ReadRow => ({ ...row, readable: true });

const PENDING: Status[] = ["proposed", "open"];

export function createDeadlineService(input: {
	db: ModuleDb;
	cases: CasesApi;
	logger: Logger;
	syncCases: SyncCases;
}) {
	const { db, cases, logger, syncCases } = input;

	const visibleTo = (ctx: RequestContext) =>
		agentVisibleCases(cases, ctx, (work) => db.run(ctx, work));

	async function toViews(
		ctx: RequestContext,
		rows: readonly ReadRow[],
	): Promise<DeadlineView[]> {
		const cited = await citedCases(
			cases,
			logger,
			ctx,
			rows.map((row) => row.caseId),
		);
		return rows.map((row) => toView(ctx, row, cited));
	}

	async function compute(ctx: RequestContext, request: CalculationInput) {
		const parsed = calculationInput.parse(request);
		const closures = await db.run(ctx, ({ tx }) =>
			loadClosures(tx, parsed.courtCode),
		);
		return { input: parsed, result: calculate(parsed, closures) };
	}

	async function resolveDate(ctx: RequestContext, choice: DateChoice) {
		const calculation: StoredCalculation | null = choice.calculation
			? await compute(ctx, choice.calculation)
			: null;
		const dueOn = choice.dueOn ?? calculation?.result.dueOn;
		if (!dueOn) {
			throw new AppError(
				"invalid_input",
				"Informe o vencimento ou os dados para calcular.",
			);
		}
		return { dueOn, calculation };
	}

	async function insert(
		ctx: RequestContext,
		data: NewDeadline,
		origin: "manual" | "agent",
	): Promise<DeadlineView> {
		if (data.caseId) await cases.require(ctx, data.caseId);
		const { dueOn, calculation } = await resolveDate(ctx, data);
		const noticeId = data.noticeId ?? null;
		const human = origin === "manual";
		const userId = actorUserId(ctx);
		const row = await db.run(ctx, async (uow) => {
			const { tx, publish, audit } = uow;
			const state = noticeId ? await lockNotice(ctx, uow, noticeId) : null;
			// O prazo segue o caso da publicação, a não ser que a pessoa escolha outro.
			const [sibling] = noticeId
				? await tx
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
						.limit(1)
				: [];
			const siblingCase = sibling?.caseId ?? null;
			const [created] = await tx
				.insert(deadlines)
				.values({
					tenantId: ctx.tenantId,
					title: data.title,
					titleSetByPerson: human,
					notes: human ? data.notes : null,
					// O que o agente escreve é justificativa, não anotação de uma pessoa.
					excerpt: human ? null : data.notes,
					status: human ? "open" : "proposed",
					dueOn,
					computedDueOn: calculation?.result.dueOn ?? null,
					calculation,
					warnings: human
						? []
						: [
								"Proposto por um agente de IA. Confira a publicação e a conta antes de confirmar.",
							],
					caseId: data.caseId ?? siblingCase,
					caseSetByPerson:
						human && data.caseId !== null && data.caseId !== siblingCase,
					cnjNumber: sibling?.cnjNumber ?? null,
					courtCode: sibling?.courtCode ?? null,
					noticeId,
					// Sem notícia da publicação ainda, trata como secreta até saber.
					secret: state !== null && state.secret !== false,
					createdByKind: ctx.actor.kind,
					createdByUserId: userId,
					confirmedAt: human ? new Date() : null,
					confirmedByUserId: human ? userId : null,
				})
				.returning();
			if (!created) throw new Error("deadline insert failed");
			await tx.insert(deadlineHistory).values({
				tenantId: ctx.tenantId,
				deadlineId: created.id,
				action: human ? "created" : "proposed",
				actorKind: ctx.actor.kind,
				actorUserId: userId,
				changes: { dueOn: { from: null, to: dueOn } },
			});
			await publish(
				human ? deadlineConfirmed : deadlineProposed,
				eventOf(created),
			);
			await audit({
				action: human ? "deadline.created" : "deadline.proposed",
				entityType: "deadline",
				entityId: created.id,
				summary: human
					? `Prazo criado para ${formatDate(dueOn)}: ${nameOf(created)}.`
					: `Agente de IA propôs prazo para ${formatDate(dueOn)}: ${nameOf(created)}.`,
			});
			return created;
		});
		const [view] = await toViews(ctx, [own(row)]);
		if (!view) throw new Error("deadline view failed");
		return view;
	}

	/** Toda alteração passa por aqui: confere a versão e o estado, grava o histórico e a trilha. */
	async function change(
		ctx: RequestContext,
		id: string,
		options: {
			version: number;
			from: Status[];
			action: "confirmed" | "edited" | "completed" | "dismissed" | "reopened";
			reason?: string | null;
			set(
				current: DeadlineRow,
				tx: Transaction,
			):
				| Partial<typeof deadlines.$inferInsert>
				| Promise<Partial<typeof deadlines.$inferInsert>>;
			summary(row: DeadlineRow): string;
			after(
				row: DeadlineRow,
				uow: UnitOfWork,
				before: DeadlineRow,
			): Promise<void>;
		},
	): Promise<DeadlineView> {
		const row = await db.run(ctx, async (uow) => {
			const { tx, audit } = uow;
			const [current] = await tx
				.select()
				.from(deadlines)
				.where(eq(deadlines.id, id));
			if (!current) throw notFound("Prazo");
			if (current.version !== options.version) throw changedMeanwhile();
			if (!options.from.includes(current.status)) {
				throw new AppError("conflict", wrongStatus(current.status), {
					status: current.status,
				});
			}
			const set = await options.set(current, tx);
			const [updated] = await tx
				.update(deadlines)
				.set({ ...set, version: current.version + 1 })
				.where(
					and(
						eq(deadlines.id, id),
						eq(deadlines.version, options.version),
						inArray(deadlines.status, options.from),
					),
				)
				.returning();
			if (!updated) throw changedMeanwhile();
			await tx.insert(deadlineHistory).values({
				tenantId: ctx.tenantId,
				deadlineId: id,
				action: options.action,
				actorKind: ctx.actor.kind,
				actorUserId: actorUserId(ctx),
				changes: changesBetween(current, updated),
				reason: options.reason ?? null,
			});
			await options.after(updated, uow, current);
			await audit({
				action: `deadline.${options.action}`,
				entityType: "deadline",
				entityId: id,
				summary: `${options.summary(updated)}: ${nameOf(updated)}.`,
			});
			return updated;
		});
		const [view] = await toViews(ctx, [own(row)]);
		if (!view) throw new Error("deadline view failed");
		return view;
	}

	/** O caso novo pode ser penal, e aí a data muda. Se `cases` falhar, a rotina periódica refaz. */
	async function afterCaseChange(
		ctx: RequestContext,
		view: DeadlineView,
	): Promise<DeadlineView> {
		try {
			await syncCases(ctx, eq(deadlines.id, view.id));
		} catch (error) {
			logger.warn({ err: error }, "case check after change failed");
			return view;
		}
		const [row] = await db.run(ctx, ({ tx }) =>
			tx.select().from(deadlines).where(eq(deadlines.id, view.id)),
		);
		const [fresh] = row ? await toViews(ctx, [own(row)]) : [];
		return fresh ?? view;
	}

	async function pendingWhere(
		ctx: RequestContext,
		filter: DeadlineFilter,
	): Promise<DeadlineSummary[]> {
		const visible = await visibleTo(ctx);
		const rows = await db.run(ctx, ({ tx }) =>
			tx
				.select(columnsFor(visible))
				.from(deadlines)
				.where(filterSql(filter, visible))
				.orderBy(...ORDERS.earliest),
		);
		return rows.map((row) => {
			const view = toView(ctx, row, new Map());
			return {
				id: view.id,
				title: view.title,
				status: view.status,
				dueOn: view.dueOn,
				earliestOn: view.earliestOn,
				needsReading: view.needsReading,
				noticeId: view.noticeId,
				cnjNumber: view.cnjNumber,
				caseId: view.caseId,
				warnings: view.warnings,
			};
		});
	}

	const api: DeadlinesApi = {
		async publicationDate(ctx, { courtCode, availableOn }) {
			const closures = await db.run(ctx, ({ tx }) =>
				loadClosures(tx, courtCode),
			);
			const { publishedOn, warnings } = publicationDate(
				courtCode,
				availableOn,
				closures,
			);
			return { publishedOn, warnings };
		},
		compute: async (ctx, request) => (await compute(ctx, request)).result,
		listPending: (ctx, { until }) =>
			pendingWhere(ctx, { status: PENDING, to: until }),
		listByCase: (ctx, caseId) => pendingWhere(ctx, { caseId }),
	};

	return {
		api,
		compute,

		async list(
			ctx: RequestContext,
			filter: DeadlineFilter,
			page: { page: number; pageSize: number },
			order: Order = "earliest",
		) {
			const visible = await visibleTo(ctx);
			const where = filterSql(filter, visible);
			const { rows, total } = await db.run(ctx, async ({ tx }) => {
				const [counted] = await tx
					.select({ total: count() })
					.from(deadlines)
					.where(where);
				const rows = await tx
					.select(columnsFor(visible))
					.from(deadlines)
					.where(where)
					.orderBy(...ORDERS[order])
					.limit(page.pageSize)
					.offset((page.page - 1) * page.pageSize);
				return { rows, total: counted?.total ?? 0 };
			});
			return { items: await toViews(ctx, rows), total, ...page };
		},

		async get(ctx: RequestContext, id: string) {
			const visible = await visibleTo(ctx);
			const { row, history, related } = await db.run(ctx, async ({ tx }) => {
				const visibility = deadlineVisibility(visible);
				const [row] = await tx
					.select(columnsFor(visible))
					.from(deadlines)
					.where(and(eq(deadlines.id, id), visibility));
				if (!row) throw notFound("Prazo");
				const history = await tx
					.select()
					.from(deadlineHistory)
					.where(eq(deadlineHistory.deadlineId, id))
					.orderBy(desc(deadlineHistory.occurredAt), desc(deadlineHistory.id));
				const links = or(
					row.noticeId ? eq(deadlines.noticeId, row.noticeId) : undefined,
					row.republicationOf
						? eq(deadlines.noticeId, row.republicationOf)
						: undefined,
					row.noticeId
						? eq(deadlines.republicationOf, row.noticeId)
						: undefined,
				);
				const related =
					links && row.readable
						? await tx
								.select(columnsFor(visible))
								.from(deadlines)
								.where(and(ne(deadlines.id, id), links, visibility))
								.orderBy(...ORDERS.earliest)
								.limit(50)
						: [];
				return { row, history, related };
			});
			const [view, ...relatedViews] = await toViews(ctx, [row, ...related]);
			if (!view) throw new Error("deadline view failed");
			const masked = !row.readable;
			const show = textFor(ctx);
			return {
				...view,
				// Conta de horas ou provisória não é "N dias"; `basis` diz qual é o caso.
				calculation:
					masked || view.basis !== "calculated" ? null : row.calculation,
				/** Outros prazos da mesma publicação, da original ou das republicações dela. */
				related: relatedViews.map((item, index) => ({
					relation:
						row.noticeId && related[index]?.noticeId === row.noticeId
							? ("same_notice" as const)
							: ("republication" as const),
					id: item.id,
					title: item.title,
					status: item.status,
					dueOn: item.dueOn,
					earliestOn: item.earliestOn,
				})),
				history: history.map((entry) => ({
					action: entry.action,
					actorKind: entry.actorKind,
					actorUserId: entry.actorUserId,
					changes: masked
						? {}
						: Object.fromEntries(
								Object.entries(entry.changes).map(([field, { from, to }]) => [
									field,
									{ from: show(from), to: show(to) },
								]),
							),
					reason: masked ? null : show(entry.reason),
					occurredAt: entry.occurredAt.toISOString(),
				})),
			};
		},

		/** Criado por uma pessoa, já nasce confirmado. */
		async create(ctx: RequestContext, data: NewDeadline) {
			assertHuman(ctx, "deadline.create");
			return insert(ctx, data, "manual");
		},

		/** Rascunho do agente: só vira prazo quando uma pessoa confirmar. */
		async propose(ctx: RequestContext, data: NewDeadline & { caseId: string }) {
			return insert(ctx, data, "agent");
		},

		/** A pessoa envia a data que está confirmando; se for outra, a troca fica no histórico. */
		async confirm(
			ctx: RequestContext,
			id: string,
			data: { version: number; dueOn: CivilDate },
		) {
			assertHuman(ctx, "deadline.confirm");
			const { userId } = ctx.actor;
			return change(ctx, id, {
				version: data.version,
				from: ["proposed"],
				action: "confirmed",
				set: (current) => ({
					status: "open",
					dueOn: data.dueOn,
					dateSettled: current.dateSettled || data.dueOn !== current.dueOn,
					confirmedAt: new Date(),
					confirmedByUserId: userId,
				}),
				summary: (row) => `Prazo confirmado para ${formatDate(row.dueOn)}`,
				async after(row, uow, before) {
					await uow.publish(deadlineConfirmed, eventOf(row));
					// Quem guardou a data proposta precisa trocar.
					if (row.dueOn !== before.dueOn) await publishChange(uow, before, row);
				},
			});
		},

		async edit(
			ctx: RequestContext,
			id: string,
			data: DateChoice & {
				version: number;
				title?: string | undefined;
				notes?: string | null | undefined;
				caseId?: string | null | undefined;
				/**
				 * A pessoa conferiu se os dias são úteis ou corridos. O formulário já vem preenchido, então sem isto a
				 * dúvida da conta anterior continua, com a data mais cedo e o aviso.
				 */
				countingConfirmed?: boolean | undefined;
				reason?: string | undefined;
			},
		) {
			assertHuman(ctx, "deadline.edit");
			if (data.caseId) await cases.require(ctx, data.caseId);
			const date =
				data.dueOn || data.calculation ? await resolveDate(ctx, data) : null;
			const view = await change(ctx, id, {
				version: data.version,
				from: PENDING,
				action: "edited",
				reason: data.reason ?? null,
				set: async (current, tx) => ({
					...(date && (await redate(tx, current, date, data))),
					...(data.title !== undefined &&
						data.title !== current.title && {
							title: data.title,
							titleSetByPerson: true,
						}),
					notes: data.notes === undefined ? current.notes : data.notes,
					caseId: data.caseId === undefined ? current.caseId : data.caseId,
					caseSetByPerson:
						current.caseSetByPerson ||
						(data.caseId !== undefined && data.caseId !== current.caseId),
				}),
				summary: (row) =>
					date
						? `Prazo alterado para ${formatDate(row.dueOn)}`
						: "Dados do prazo alterados",
				async after(row, uow, before) {
					await moveTasks(uow.tx, before, row.caseId);
					await publishChange(uow, before, row);
				},
			});
			return data.caseId === undefined ? view : afterCaseChange(ctx, view);
		},

		async complete(
			ctx: RequestContext,
			id: string,
			data: { version: number; note?: string | undefined },
		) {
			assertHuman(ctx, "deadline.complete");
			const { userId } = ctx.actor;
			return change(ctx, id, {
				version: data.version,
				from: ["open"],
				action: "completed",
				reason: data.note ?? null,
				set: () => ({
					status: "done",
					closedAt: new Date(),
					closedByUserId: userId,
					closingNote: data.note ?? null,
				}),
				summary: (row) =>
					`Prazo de ${formatDate(row.dueOn)} marcado como cumprido`,
				after: (row, { publish }) => publish(deadlineCompleted, eventOf(row)),
			});
		},

		async dismiss(
			ctx: RequestContext,
			id: string,
			data: { version: number; reason: string },
		) {
			assertHuman(ctx, "deadline.dismiss");
			const { userId } = ctx.actor;
			return change(ctx, id, {
				version: data.version,
				from: PENDING,
				action: "dismissed",
				reason: data.reason,
				set: () => ({
					status: "dismissed",
					closedAt: new Date(),
					closedByUserId: userId,
					closingNote: data.reason,
				}),
				summary: (row) => `Prazo de ${formatDate(row.dueOn)} dispensado`,
				after: (row, uow, before) => publishChange(uow, before, row),
			});
		},

		/** Volta para onde estava: se ninguém confirmou a data, volta a ser proposta. */
		async reopen(
			ctx: RequestContext,
			id: string,
			data: { version: number; reason?: string | undefined },
		) {
			assertHuman(ctx, "deadline.reopen");
			const view = await change(ctx, id, {
				version: data.version,
				from: ["done", "dismissed"],
				action: "reopened",
				reason: data.reason ?? null,
				set: async (current, tx) => ({
					...(await recheckClosures(tx, current)),
					status: current.confirmedByUserId ? "open" : "proposed",
					closedAt: null,
					closedByUserId: null,
					closingNote: null,
				}),
				summary: (row) => `Prazo de ${formatDate(row.dueOn)} reaberto`,
				after: (row, uow, before) => publishChange(uow, before, row),
			});
			return afterCaseChange(ctx, view);
		},
	};
}
export type DeadlineService = ReturnType<typeof createDeadlineService>;

/** Data nova escolhida por uma pessoa, com o que ainda sobrou de dúvida. */
async function redate(
	tx: Transaction,
	current: DeadlineRow,
	date: { dueOn: CivilDate; calculation: StoredCalculation | null },
	choice: DateChoice & { countingConfirmed?: boolean | undefined },
): Promise<Partial<typeof deadlines.$inferInsert>> {
	const { dueOn } = date;
	const warnings = withoutDateWarnings(current.warnings);
	if (!date.calculation) {
		return {
			dueOn,
			warnings,
			title: retitle(current, { dueOn, calculation: null }),
			// O formulário devolve a data que já estava lá: isso não é escolha.
			dateSettled: current.dateSettled || dueOn !== current.dueOn,
		};
	}
	const { input } = date.calculation;
	const confirmed = choice.countingConfirmed === true;
	const calculation =
		!confirmed && current.calculation && hasOpenCounting(current.calculation)
			? calculateUnsure(input, await loadClosures(tx, input.courtCode))
			: date.calculation;
	return {
		dueOn,
		warnings,
		calculation,
		title: retitle(current, { dueOn, calculation }),
		computedDueOn: current.computedDueOn ?? calculation.result.dueOn,
		dateSettled:
			dueOn !== calculation.result.dueOn ||
			// Confirmar os dias não responde se o prazo para no recesso, a não ser que a pessoa tenha dito.
			(confirmed &&
				(calculation.result.alternative === null ||
					input.recess !== undefined)),
	};
}

/** Feriado apagado enquanto o prazo estava encerrado não avisou ninguém: confere na volta. */
async function recheckClosures(tx: Transaction, row: DeadlineRow) {
	if (!row.calculation) return {};
	const closures = await loadClosures(tx, row.calculation.input.courtCode);
	const earlier = earlierNow(row, closures);
	if (!earlier) return {};
	return {
		calculation: earlier.calculation,
		dateSettled: false,
		warnings: [
			`Os feriados cadastrados mudaram enquanto este prazo estava encerrado. Agora a conta dá ${formatDate(earlier.dueOn)}. Confira e altere a data.`,
			...withoutDateWarnings(row.warnings),
		],
	};
}

function filterSql(filter: DeadlineFilter, visible: Visible): SQL | undefined {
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

function basisOf(row: DeadlineRow): DateBasis {
	const kind = row.calculation && (row.calculation.term?.kind ?? "days");
	if (kind === "days") return "calculated";
	if (kind === "provisional" && !isReplaced(row)) return kind;
	if (kind === "hours" && row.dueOn === row.calculation?.result.dueOn) {
		return kind;
	}
	return row.createdByKind === "system" && row.dueOn === row.computedDueOn
		? "notice"
		: "typed";
}

function toView(
	ctx: RequestContext,
	row: ReadRow,
	cited: Map<string, CaseSummary>,
): DeadlineView {
	const masked = !row.readable;
	const show = textFor(ctx);
	const computed = row.calculation?.result;
	const replaced = isReplaced(row);
	const found = row.caseId && !masked ? cited.get(row.caseId) : undefined;
	const [proceeding, ...others] = found?.proceedings ?? [];
	const only =
		row.noticeId === null && others.length === 0 ? proceeding : undefined;
	const warnings = [
		...row.warnings,
		...(replaced ? [] : (computed?.warnings ?? [])),
	];
	if (computed && !replaced && row.dueOn > computed.dueOn) {
		warnings.unshift(
			`O vencimento escolhido (${formatDate(row.dueOn)}) é DEPOIS do calculado (${formatDate(computed.dueOn)}).`,
		);
	}
	return {
		id: row.id,
		title: masked ? "Publicação com conteúdo reservado" : show(row.title),
		notes: masked ? null : show(row.notes),
		status: row.status,
		dueOn: row.dueOn,
		earliestOn: row.earliestOn,
		needsReading: row.needsReading,
		computedDueOn: row.computedDueOn,
		overdue: PENDING.includes(row.status) && row.earliestOn < today(),
		warnings: masked
			? [
					"O conteúdo não aparece para agentes. Abra o Rito para ver e confirmar.",
				]
			: warnings.map(show),
		basis: basisOf(row),
		officialCalendar: computed?.officialCalendar ?? null,
		alternative:
			masked || row.dateSettled ? null : (computed?.alternative ?? null),
		excerpt: masked ? null : show(row.excerpt),
		caseId: masked ? null : row.caseId,
		caseTitle: show(found?.title ?? null),
		noticeId: masked ? null : row.noticeId,
		cnjNumber: masked ? null : (row.cnjNumber ?? only?.cnjNumber ?? null),
		courtCode: masked
			? null
			: (row.courtCode ??
				only?.courtCode ??
				row.calculation?.input.courtCode ??
				null),
		createdByKind: row.createdByKind,
		createdByUserId: row.createdByUserId,
		confirmedAt: row.confirmedAt?.toISOString() ?? null,
		closedAt: row.closedAt?.toISOString() ?? null,
		closingNote: masked ? null : show(row.closingNote),
		version: row.version,
		createdAt: row.createdAt.toISOString(),
	};
}

function changedMeanwhile(): AppError {
	return new AppError(
		"conflict",
		"Este prazo mudou enquanto você olhava. Atualize a tela e confira antes de continuar.",
	);
}

function wrongStatus(status: Status): string {
	switch (status) {
		case "proposed":
			return "Este prazo ainda não foi confirmado. Confirme a data antes.";
		case "open":
			return "Este prazo já está confirmado e em aberto.";
		case "done":
			return "Este prazo já foi cumprido.";
		case "dismissed":
			return "Este prazo foi dispensado.";
	}
}

/**
 * Painel de agora, hoje e próximos 7 dias. O que ainda é só leitura fica à parte em `readings`, para a data
 * provisória não esconder prazo de verdade; `total` conta tudo, mesmo o que não coube em `items`.
 */
export async function deadlineBoard(
	service: DeadlineService,
	ctx: RequestContext,
) {
	const now = today();
	const section = async (filter: DeadlineFilter, order?: Order) => {
		const { items, total } = await service.list(
			ctx,
			{ needsReading: false, ...filter },
			{ page: 1, pageSize: 100 },
			order,
		);
		return { items, total };
	};
	return {
		today: now,
		overdue: await section({ overdue: true }, "rescue"),
		dueToday: await section({ status: PENDING, from: now, to: now }),
		nextSevenDays: await section({
			status: PENDING,
			from: addDays(now, 1),
			to: addDays(now, 7),
		}),
		toConfirm: await section({ status: ["proposed"] }),
		readings: await section({ needsReading: true }, "newest"),
	};
}
