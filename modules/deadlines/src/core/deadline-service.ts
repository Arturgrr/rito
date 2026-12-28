import {
	type CasesApi,
	type DeadlineSummary,
	type DeadlinesApi,
	deadlineChanged,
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
	gte,
	inArray,
	isNull,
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
	tasks,
} from "../persistence/schema.ts";
import {
	type CalculationInput,
	calculate,
	calculationInput,
	publicationDate,
} from "./calculate.ts";
import { loadClosures } from "./closure-service.ts";
import { formatDate } from "./text.ts";
import {
	agentVisibleCases,
	caseTitles,
	deadlineVisibility,
	isMaskedForAgent,
	textFor,
} from "./visibility.ts";

export type DeadlineRow = typeof deadlines.$inferSelect;
type Status = DeadlineRow["status"];
type Changes = Record<string, { from: string | null; to: string | null }>;

export interface DeadlineFilter {
	status?: Status[] | undefined;
	caseId?: string | undefined;
	from?: CivilDate | undefined;
	to?: CivilDate | undefined;
	/** Vencidos e ainda não resolvidos. */
	overdue?: boolean | undefined;
}

export interface DeadlineView {
	id: string;
	title: string;
	notes: string | null;
	status: Status;
	dueOn: CivilDate;
	computedDueOn: CivilDate | null;
	overdue: boolean;
	warnings: string[];
	/** Nulo se a data não veio de conta. */
	officialCalendar: boolean | null;
	excerpt: string | null;
	caseId: string | null;
	caseTitle: string | null;
	noticeId: string | null;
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
}

const PENDING: Status[] = ["proposed", "open"];

export function createDeadlineService(input: {
	db: ModuleDb;
	cases: CasesApi;
	logger: Logger;
}) {
	const { db, cases, logger } = input;

	const visibleTo = (ctx: RequestContext) =>
		agentVisibleCases(cases, ctx, (work) => db.run(ctx, work));

	async function toViews(
		ctx: RequestContext,
		rows: readonly DeadlineRow[],
	): Promise<DeadlineView[]> {
		const titles = await caseTitles(
			cases,
			logger,
			ctx,
			rows.map((row) => row.caseId),
		);
		return rows.map((row) => toView(ctx, row, titles));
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
		const human = origin === "manual";
		const userId = actorUserId(ctx);
		const row = await db.run(ctx, async ({ tx, publish, audit }) => {
			const [created] = await tx
				.insert(deadlines)
				.values({
					tenantId: ctx.tenantId,
					title: data.title,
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
					caseId: data.caseId,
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
					? `Prazo criado para ${formatDate(dueOn)}.`
					: `Agente de IA propôs prazo para ${formatDate(dueOn)}.`,
			});
			return created;
		});
		const [view] = await toViews(ctx, [row]);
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
			set(current: DeadlineRow): Partial<typeof deadlines.$inferInsert>;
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
			const set = options.set(current);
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
				summary: options.summary(updated),
			});
			return updated;
		});
		const [view] = await toViews(ctx, [row]);
		if (!view) throw new Error("deadline view failed");
		return view;
	}

	async function pendingWhere(
		ctx: RequestContext,
		where: SQL | undefined,
	): Promise<DeadlineSummary[]> {
		const visible = await visibleTo(ctx);
		const rows = await db.run(ctx, ({ tx }) =>
			tx
				.select()
				.from(deadlines)
				.where(and(where, deadlineVisibility(visible)))
				.orderBy(asc(deadlines.dueOn), asc(deadlines.id)),
		);
		return rows.map((row) => {
			const view = toView(ctx, row, new Map());
			return {
				id: view.id,
				title: view.title,
				status: view.status,
				dueOn: view.dueOn,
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
			pendingWhere(
				ctx,
				and(inArray(deadlines.status, PENDING), lte(deadlines.dueOn, until)),
			),
		listByCase: (ctx, caseId) =>
			pendingWhere(ctx, eq(deadlines.caseId, caseId)),
	};

	return {
		api,
		compute,

		async list(
			ctx: RequestContext,
			filter: DeadlineFilter,
			page: { page: number; pageSize: number },
		) {
			const visible = await visibleTo(ctx);
			const where = and(filterSql(filter), deadlineVisibility(visible));
			const { rows, total } = await db.run(ctx, async ({ tx }) => {
				const [counted] = await tx
					.select({ total: count() })
					.from(deadlines)
					.where(where);
				const rows = await tx
					.select()
					.from(deadlines)
					.where(where)
					.orderBy(asc(deadlines.dueOn), asc(deadlines.id))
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
					.select()
					.from(deadlines)
					.where(and(eq(deadlines.id, id), visibility));
				if (!row) throw notFound("Prazo");
				const history = await tx
					.select()
					.from(deadlineHistory)
					.where(eq(deadlineHistory.deadlineId, id))
					.orderBy(desc(deadlineHistory.occurredAt), desc(deadlineHistory.id));
				const links = or(
					row.republicationOf
						? eq(deadlines.noticeId, row.republicationOf)
						: undefined,
					row.noticeId ? eq(deadlines.noticeId, row.noticeId) : undefined,
					row.noticeId
						? eq(deadlines.republicationOf, row.noticeId)
						: undefined,
				);
				const related = links
					? await tx
							.select()
							.from(deadlines)
							.where(and(ne(deadlines.id, id), links, visibility))
							.orderBy(asc(deadlines.dueOn))
							.limit(50)
					: [];
				return { row, history, related };
			});
			const [view, ...relatedViews] = await toViews(ctx, [row, ...related]);
			if (!view) throw new Error("deadline view failed");
			const masked = isMaskedForAgent(ctx, row);
			const show = textFor(ctx);
			return {
				...view,
				calculation: masked ? null : row.calculation,
				/** Outros prazos da mesma publicação, da original ou das republicações dela. */
				related: relatedViews.map((item) => ({
					id: item.id,
					title: item.title,
					status: item.status,
					dueOn: item.dueOn,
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
				set: () => ({
					status: "open",
					dueOn: data.dueOn,
					confirmedAt: new Date(),
					confirmedByUserId: userId,
				}),
				summary: (row) => `Prazo confirmado para ${formatDate(row.dueOn)}.`,
				after: (row, { publish }) => publish(deadlineConfirmed, eventOf(row)),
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
				reason?: string | undefined;
			},
		) {
			assertHuman(ctx, "deadline.edit");
			if (data.caseId) await cases.require(ctx, data.caseId);
			const date =
				data.dueOn || data.calculation ? await resolveDate(ctx, data) : null;
			return change(ctx, id, {
				version: data.version,
				from: PENDING,
				action: "edited",
				reason: data.reason ?? null,
				set: (current) => ({
					title: data.title ?? current.title,
					notes: data.notes === undefined ? current.notes : data.notes,
					caseId: data.caseId === undefined ? current.caseId : data.caseId,
					caseSetByPerson:
						current.caseSetByPerson ||
						(data.caseId !== undefined && data.caseId !== current.caseId),
					...(date && { dueOn: date.dueOn }),
					...(date?.calculation && {
						calculation: date.calculation,
						computedDueOn:
							current.computedDueOn ?? date.calculation.result.dueOn,
					}),
				}),
				summary: (row) =>
					date
						? `Prazo alterado. Vencimento: ${formatDate(row.dueOn)}.`
						: "Dados do prazo alterados.",
				async after(row, uow, before) {
					await moveTasks(uow.tx, before, row.caseId);
					await publishChange(uow, before, row);
				},
			});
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
					`Prazo de ${formatDate(row.dueOn)} marcado como cumprido.`,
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
				summary: (row) => `Prazo de ${formatDate(row.dueOn)} dispensado.`,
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
			return change(ctx, id, {
				version: data.version,
				from: ["done", "dismissed"],
				action: "reopened",
				reason: data.reason ?? null,
				set: (current) => ({
					status: current.confirmedByUserId ? "open" : "proposed",
					closedAt: null,
					closedByUserId: null,
					closingNote: null,
				}),
				summary: (row) => `Prazo de ${formatDate(row.dueOn)} reaberto.`,
				after: (row, uow, before) => publishChange(uow, before, row),
			});
		},
	};
}
export type DeadlineService = ReturnType<typeof createDeadlineService>;

function filterSql(filter: DeadlineFilter): SQL | undefined {
	return and(
		filter.status?.length
			? inArray(deadlines.status, filter.status)
			: undefined,
		filter.caseId ? eq(deadlines.caseId, filter.caseId) : undefined,
		filter.from ? gte(deadlines.dueOn, filter.from) : undefined,
		filter.to ? lte(deadlines.dueOn, filter.to) : undefined,
		filter.overdue
			? and(inArray(deadlines.status, PENDING), lt(deadlines.dueOn, today()))
			: undefined,
	);
}

/** Quem guarda cópia do prazo só precisa saber se mudou a data, o título ou o caso. */
export async function publishChange(
	{ publish }: UnitOfWork,
	before: DeadlineRow,
	after: DeadlineRow,
): Promise<void> {
	if (
		before.dueOn === after.dueOn &&
		before.title === after.title &&
		before.caseId === after.caseId &&
		before.status === after.status
	) {
		return;
	}
	await publish(deadlineChanged, {
		...eventOf(after),
		status: after.status,
		previousDueOn: before.dueOn,
	});
}

export function eventOf(row: DeadlineRow) {
	return {
		deadlineId: row.id,
		caseId: row.caseId,
		title: row.title,
		dueOn: row.dueOn,
	};
}

function toView(
	ctx: RequestContext,
	row: DeadlineRow,
	titles: Map<string, string>,
): DeadlineView {
	const masked = isMaskedForAgent(ctx, row);
	const show = textFor(ctx);
	const computed = row.calculation?.result;
	const warnings = [...row.warnings, ...(computed?.warnings ?? [])];
	if (computed && row.dueOn > computed.dueOn) {
		warnings.unshift(
			`O vencimento escolhido (${formatDate(row.dueOn)}) é DEPOIS do calculado (${formatDate(computed.dueOn)}).`,
		);
	}
	return {
		id: row.id,
		title: masked ? "Publicação de processo sem caso no Rito" : show(row.title),
		notes: masked ? null : show(row.notes),
		status: row.status,
		dueOn: row.dueOn,
		computedDueOn: row.computedDueOn,
		overdue: PENDING.includes(row.status) && row.dueOn < today(),
		warnings: masked
			? [
					"O conteúdo não aparece para agentes. Abra o Rito para ver e confirmar.",
				]
			: warnings.map(show),
		officialCalendar: computed?.officialCalendar ?? null,
		excerpt: masked ? null : show(row.excerpt),
		caseId: row.caseId,
		caseTitle: row.caseId ? show(titles.get(row.caseId) ?? null) : null,
		noticeId: masked ? null : row.noticeId,
		createdByKind: row.createdByKind,
		createdByUserId: row.createdByUserId,
		confirmedAt: row.confirmedAt?.toISOString() ?? null,
		closedAt: row.closedAt?.toISOString() ?? null,
		closingNote: masked ? null : show(row.closingNote),
		version: row.version,
		createdAt: row.createdAt.toISOString(),
	};
}

export function changesBetween(
	before: DeadlineRow,
	after: DeadlineRow,
): Changes {
	const changes: Changes = {};
	for (const field of [
		"title",
		"notes",
		"status",
		"dueOn",
		"caseId",
	] as const) {
		if (before[field] !== after[field]) {
			changes[field] = { from: before[field], to: after[field] };
		}
	}
	const oldDate = before.calculation?.result.dueOn ?? null;
	const newDate = after.calculation?.result.dueOn ?? null;
	if (oldDate !== newDate) {
		changes.calculatedDueOn = { from: oldDate, to: newDate };
	}
	return changes;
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

/** A tarefa que seguia o caso do prazo vai junto; a que uma pessoa ligou a outro caso fica. */
export async function moveTasks(
	tx: Transaction,
	before: Pick<DeadlineRow, "id" | "caseId">,
	caseId: string | null,
): Promise<void> {
	if (before.caseId === caseId) return;
	await tx
		.update(tasks)
		.set({ caseId, version: sql`${tasks.version} + 1` })
		.where(
			and(
				eq(tasks.deadlineId, before.id),
				before.caseId ? eq(tasks.caseId, before.caseId) : isNull(tasks.caseId),
			),
		);
}

/** Painel de agora, hoje e próximos 7 dias. */
export async function deadlineBoard(
	service: DeadlineService,
	ctx: RequestContext,
) {
	const now = today();
	const section = async (filter: DeadlineFilter) => {
		const { items, total } = await service.list(ctx, filter, {
			page: 1,
			pageSize: 100,
		});
		return { items, total };
	};
	return {
		today: now,
		overdue: await section({ overdue: true }),
		dueToday: await section({ status: PENDING, from: now, to: now }),
		nextSevenDays: await section({
			status: PENDING,
			from: addDays(now, 1),
			to: addDays(now, 7),
		}),
		toConfirm: await section({ status: ["proposed"] }),
	};
}
