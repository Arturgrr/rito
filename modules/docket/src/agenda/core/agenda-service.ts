import {
	type AgendaApi,
	type AppointmentSummary,
	appointmentCancelled,
	appointmentProposed,
	appointmentScheduled,
	type CasesApi,
} from "@rito/contracts";
import type { ModuleDb, Transaction, UnitOfWork } from "@rito/db";
import {
	AppError,
	actorUserId,
	assertHuman,
	assertNotAgent,
	type CivilDate,
	hideTaxIds,
	type Logger,
	notFound,
	type RequestContext,
} from "@rito/module-kit";
import {
	and,
	asc,
	count,
	eq,
	gt,
	inArray,
	isNotNull,
	isNull,
	lt,
	ne,
	or,
	type SQL,
} from "drizzle-orm";
import {
	appointmentChanges,
	appointments,
} from "../../database/schema/index.ts";
import {
	officeDate,
	officeIso,
	type Period,
	periodBetween,
} from "./office-time.ts";

type Row = typeof appointments.$inferSelect;
type Status = Row["status"];
type Change = typeof appointmentChanges.$inferInsert;

export type When =
	| { allDay: false; startsAt: string; endsAt: string }
	/** Dias civis de São Paulo, os dois incluídos. */
	| { allDay: true; startsOn: CivilDate; endsOn: CivilDate };

export interface AppointmentDetails {
	title: string;
	kind: Row["kind"];
	location: string | null;
	videoUrl: string | null;
	caseId: string | null;
	notes: string | null;
}

export type AppointmentInput = AppointmentDetails & { when: When };

const MAX_DAYS = 366;
/** Mais apertado que `plausibleDate`, que aceita 2062: compromisso não se marca com 10 anos de distância. */
const MAX_DISTANCE_DAYS = 10 * 366;
const kindLabel = {
	hearing: "Audiência",
	meeting: "Reunião",
	expert_examination: "Perícia",
	other: "Compromisso",
} as const;
const statusLabel = {
	proposed: "uma proposta ainda não confirmada",
	scheduled: "um compromisso já agendado",
	done: "um compromisso já realizado",
	cancelled: "um compromisso cancelado",
} as const;

export function createAgendaService(input: {
	db: ModuleDb;
	cases: CasesApi;
	logger: Logger;
}) {
	const { db, cases, logger } = input;

	/**
	 * O agente só vê compromisso sem caso ou de caso que o módulo `cases` mostra a ele. Vira filtro
	 * na consulta, para a contagem e a paginação também não revelarem o que foi escondido.
	 */
	async function visibleTo(
		ctx: RequestContext,
		where: SQL | undefined,
	): Promise<SQL | undefined> {
		if (ctx.actor.kind !== "agent") return where;
		const linked = await db.run(ctx, ({ tx }) =>
			tx
				.selectDistinct({ caseId: appointments.caseId })
				.from(appointments)
				.where(and(where, isNotNull(appointments.caseId))),
		);
		const ids = linked.flatMap(({ caseId }) => caseId ?? []);
		const visible = ids.length > 0 ? await cases.getByIds(ctx, ids) : [];
		return and(
			where,
			or(
				isNull(appointments.caseId),
				inArray(
					appointments.caseId,
					visible.map(({ id }) => id),
				),
			),
		);
	}

	/** O nome do caso é só enfeite: se `cases` falhar, a agenda continua abrindo. */
	async function withCaseTitles(ctx: RequestContext, rows: Row[]) {
		const ids = [...new Set(rows.flatMap(({ caseId }) => caseId ?? []))];
		const titles = new Map<string, string>();
		if (ids.length > 0) {
			try {
				for (const found of await cases.getByIds(ctx, ids)) {
					titles.set(found.id, textFor(ctx, found.title));
				}
			} catch (error) {
				logger.warn({ err: error }, "agenda: case titles unavailable");
			}
		}
		return rows.map((row) => toView(textsFor(ctx, row), titles));
	}

	async function load(ctx: RequestContext, id: string) {
		const { row, changes } = await db.run(ctx, async ({ tx }) => {
			const [row] = await tx
				.select()
				.from(appointments)
				.where(eq(appointments.id, id));
			if (!row) throw notFound("Compromisso");
			const changes = await tx
				.select()
				.from(appointmentChanges)
				.where(eq(appointmentChanges.appointmentId, id))
				.orderBy(asc(appointmentChanges.id));
			return { row, changes };
		});
		const [appointment] = await withCaseTitles(ctx, [row]);
		if (!appointment) throw notFound("Compromisso");
		return {
			...appointment,
			conflicts: await conflictsOf(ctx, row),
			history: changes.map((change) => ({
				action: change.action,
				at: officeIso(change.createdAt),
				userId: change.userId,
				reason: change.reason,
				previousStartsAt: change.previousStartsAt
					? officeIso(change.previousStartsAt)
					: null,
				previousEndsAt: change.previousEndsAt
					? officeIso(change.previousEndsAt)
					: null,
			})),
		};
	}

	/** Choque de horário só avisa, nunca impede: a pauta do fórum não espera a agenda. */
	async function conflictsOf(ctx: RequestContext, row: Row) {
		if (row.status === "done" || row.status === "cancelled") return [];
		const where = await visibleTo(
			ctx,
			and(
				overlaps(row),
				ne(appointments.id, row.id),
				inArray(appointments.status, ["proposed", "scheduled"]),
			),
		);
		const rows = await db.run(ctx, ({ tx }) =>
			tx
				.select()
				.from(appointments)
				.where(where)
				.orderBy(asc(appointments.startsAt), asc(appointments.id))
				.limit(20),
		);
		return rows.map(
			({ id, title, kind, status, startsAt, endsAt, allDay }) => ({
				id,
				title: textFor(ctx, title),
				kind,
				status,
				startsAt: officeIso(startsAt),
				endsAt: officeIso(endsAt),
				allDay,
			}),
		);
	}

	async function insert(
		ctx: RequestContext,
		data: AppointmentInput,
		status: "proposed" | "scheduled",
	) {
		const { when, ...details } = data;
		const period = resolveWhen(when);
		if (data.caseId) await cases.require(ctx, data.caseId);
		const id = await db.run(ctx, async (uow) => {
			const [row] = await uow.tx
				.insert(appointments)
				.values({
					...details,
					...period,
					allDay: when.allDay,
					status,
					tenantId: ctx.tenantId,
					createdByUserId: actorUserId(ctx),
					proposedByClientId:
						ctx.actor.kind === "agent" ? ctx.actor.clientId : null,
				})
				.returning();
			if (!row) throw new Error("appointment insert returned nothing");
			if (status === "scheduled") await announce(uow, row);
			else await uow.publish(appointmentProposed, eventOf(row));
			await uow.audit({
				action: `appointment.${status}`,
				entityType: "appointment",
				entityId: row.id,
				summary: `${kindLabel[row.kind]} de ${describe(row)} ${status === "scheduled" ? "entrou na agenda" : "foi proposta e aguarda confirmação"}.`,
			});
			return row.id;
		});
		return load(ctx, id);
	}

	/** Trava a linha, confere a situação e grava mudança, histórico e trilha juntos. */
	async function change(
		ctx: RequestContext,
		id: string,
		allowed: readonly Status[],
		work: (
			uow: UnitOfWork,
			row: Row,
		) => Promise<
			| {
					action: Change["action"];
					did: string;
					row: Row;
					reason?: string | null;
			  }
			| undefined
		>,
	) {
		const userId = actorUserId(ctx);
		if (!userId) throw new Error("change requires a person");
		await db.run(ctx, async (uow) => {
			const [before] = await uow.tx
				.select()
				.from(appointments)
				.where(eq(appointments.id, id))
				.for("update");
			if (!before) throw notFound("Compromisso");
			if (!allowed.includes(before.status)) {
				throw new AppError(
					"conflict",
					`Não dá para fazer isso com ${statusLabel[before.status]}. Atualize a tela.`,
				);
			}
			const result = await work(uow, before);
			if (!result) return;
			const moved = result.action === "rescheduled";
			await uow.tx.insert(appointmentChanges).values({
				tenantId: ctx.tenantId,
				appointmentId: id,
				action: result.action,
				userId,
				reason: result.reason ?? null,
				previousStartsAt: moved ? before.startsAt : null,
				previousEndsAt: moved ? before.endsAt : null,
			});
			await uow.audit({
				action: `appointment.${result.action}`,
				entityType: "appointment",
				entityId: id,
				summary: `${kindLabel[result.row.kind]} de ${describe(before)}: ${result.did}.`,
			});
		});
		return load(ctx, id);
	}

	async function list(
		ctx: RequestContext,
		filter: {
			from: string;
			to: string;
			caseId?: string;
			status?: Status;
			page: number;
			pageSize: number;
		},
	) {
		const { page, pageSize } = filter;
		const where = await visibleTo(
			ctx,
			and(
				overlaps(periodBetween(filter)),
				filter.caseId ? eq(appointments.caseId, filter.caseId) : undefined,
				filter.status
					? eq(appointments.status, filter.status)
					: ne(appointments.status, "cancelled"),
			),
		);
		const { rows, total } = await db.run(ctx, async ({ tx }) => {
			const [counted] = await tx
				.select({ total: count() })
				.from(appointments)
				.where(where);
			const rows = await tx
				.select()
				.from(appointments)
				.where(where)
				.orderBy(asc(appointments.startsAt), asc(appointments.id))
				.limit(pageSize)
				.offset((page - 1) * pageSize);
			return { rows, total: counted?.total ?? 0 };
		});
		return { items: await withCaseTitles(ctx, rows), total, page, pageSize };
	}

	const api: AgendaApi = {
		/** Sem os cancelados. Inclui propostas: confira `status` antes de tratar como certo. */
		async listBetween(ctx, range): Promise<AppointmentSummary[]> {
			const where = await visibleTo(
				ctx,
				and(
					overlaps(periodBetween(range)),
					ne(appointments.status, "cancelled"),
				),
			);
			const rows = await db.run(ctx, ({ tx }) =>
				tx
					.select()
					.from(appointments)
					.where(where)
					.orderBy(asc(appointments.startsAt), asc(appointments.id)),
			);
			return rows
				.map((stored) => textsFor(ctx, stored))
				.map((row) => ({
					id: row.id,
					title: row.title,
					kind: row.kind,
					status: row.status,
					startsAt: officeIso(row.startsAt),
					endsAt: officeIso(row.endsAt),
					location: row.location ?? row.videoUrl,
					caseId: row.caseId,
				}));
		},
	};

	return {
		api,
		list,

		async get(ctx: RequestContext, id: string) {
			assertNotAgent(ctx, "appointment.get");
			return load(ctx, id);
		},

		async schedule(ctx: RequestContext, data: AppointmentInput) {
			assertHuman(ctx, "appointment.schedule");
			return insert(ctx, data, "scheduled");
		},

		/** Único caminho do agente de IA: nada vai para a agenda sem uma pessoa confirmar. */
		async propose(ctx: RequestContext, data: AppointmentInput) {
			return insert(ctx, data, "proposed");
		},

		async confirm(ctx: RequestContext, id: string) {
			assertHuman(ctx, "appointment.confirm");
			return change(ctx, id, ["proposed"], async (uow) => {
				const row = await update(uow.tx, id, { status: "scheduled" });
				await announce(uow, row);
				return { action: "confirmed", did: "proposta confirmada", row };
			});
		},

		async discard(ctx: RequestContext, id: string, reason: string | null) {
			assertHuman(ctx, "appointment.discard");
			return change(ctx, id, ["proposed"], async ({ tx }) => {
				const row = await update(tx, id, { status: "cancelled" });
				return { action: "discarded", did: "proposta descartada", row, reason };
			});
		},

		async edit(
			ctx: RequestContext,
			id: string,
			data: Partial<AppointmentDetails>,
		) {
			assertHuman(ctx, "appointment.edit");
			if (data.caseId) await cases.require(ctx, data.caseId);
			return change(
				ctx,
				id,
				["proposed", "scheduled", "done"],
				async (uow, before) => {
					const row = await update(uow.tx, id, data);
					// O aviso leva título e caso; quem agenda lembrete precisa dos novos.
					if (
						row.status === "scheduled" &&
						(row.title !== before.title || row.caseId !== before.caseId)
					) {
						await announce(uow, row);
					}
					return { action: "edited", did: "dados alterados", row };
				},
			);
		},

		async reschedule(
			ctx: RequestContext,
			id: string,
			data: { when: When; reason: string | null },
		) {
			assertHuman(ctx, "appointment.reschedule");
			const period = resolveWhen(data.when);
			const { allDay } = data.when;
			return change(ctx, id, ["proposed", "scheduled"], async (uow, before) => {
				if (
					before.allDay === allDay &&
					before.startsAt.getTime() === period.startsAt.getTime() &&
					before.endsAt.getTime() === period.endsAt.getTime()
				) {
					return undefined;
				}
				const row = await update(uow.tx, id, { ...period, allDay });
				if (row.status === "scheduled") await announce(uow, row);
				return {
					action: "rescheduled",
					did: `horário mudou para ${describe(row)}`,
					row,
					reason: data.reason,
				};
			});
		},

		async cancel(ctx: RequestContext, id: string, reason: string | null) {
			assertHuman(ctx, "appointment.cancel");
			return change(ctx, id, ["scheduled"], async (uow) => {
				const row = await update(uow.tx, id, { status: "cancelled" });
				await uow.publish(appointmentCancelled, eventOf(row));
				return { action: "cancelled", did: "cancelado", row, reason };
			});
		},

		async complete(ctx: RequestContext, id: string) {
			assertHuman(ctx, "appointment.complete");
			return change(ctx, id, ["scheduled"], async ({ tx }, before) => {
				// Dar por feito antes da hora tiraria da vista uma audiência que ainda vai acontecer.
				if (before.startsAt > new Date()) {
					throw new AppError(
						"unprocessable",
						"Este compromisso ainda não começou. Remarque ou cancele, se for o caso.",
					);
				}
				const row = await update(tx, id, { status: "done" });
				return { action: "done", did: "marcado como realizado", row };
			});
		},
	};
}

export type AgendaService = ReturnType<typeof createAgendaService>;

function resolveWhen(when: When): Period {
	const period = when.allDay
		? periodBetween({ from: when.startsOn, to: when.endsOn })
		: periodBetween({ from: when.startsAt, to: when.endsAt });
	const distance = Math.abs(period.startsAt.getTime() - Date.now());
	if (distance > MAX_DISTANCE_DAYS * 86_400_000) {
		throw new AppError("invalid_input", "Confira o ano do compromisso.");
	}
	const days =
		(period.endsAt.getTime() - period.startsAt.getTime()) / 86_400_000;
	if (days > MAX_DAYS) {
		throw new AppError(
			"invalid_input",
			"O compromisso passa de um ano. Confira as datas.",
		);
	}
	return period;
}

function overlaps(period: Period): SQL | undefined {
	return and(
		lt(appointments.startsAt, period.endsAt),
		gt(appointments.endsAt, period.startsAt),
	);
}

async function update(
	tx: Transaction,
	id: string,
	values: Partial<typeof appointments.$inferInsert>,
): Promise<Row> {
	const [row] = await tx
		.update(appointments)
		.set(values)
		.where(eq(appointments.id, id))
		.returning();
	if (!row) throw notFound("Compromisso");
	return row;
}

function eventOf(row: Row) {
	return {
		appointmentId: row.id,
		caseId: row.caseId,
		title: row.title,
		startsAt: officeIso(row.startsAt),
	};
}

/** Também sai ao remarcar: vale sempre o último aviso de cada `appointmentId`. */
function announce(uow: UnitOfWork, row: Row): Promise<void> {
	return uow.publish(appointmentScheduled, eventOf(row));
}

/** `10/03/2026 14:00`, ou só o dia quando é o dia inteiro. */
function describe(row: Pick<Row, "startsAt" | "allDay">): string {
	const iso = officeIso(row.startsAt);
	const day = iso.slice(0, 10).split("-").reverse().join("/");
	return row.allDay ? day : `${day} ${iso.slice(11, 16)}`;
}

/** Texto livre pode ter CPF ou CNPJ digitado; para agente de IA ele sai oculto. */
function textFor(ctx: RequestContext, text: string): string {
	return ctx.actor.kind === "agent" ? hideTaxIds(text) : text;
}

function textsFor(ctx: RequestContext, row: Row): Row {
	return {
		...row,
		title: textFor(ctx, row.title),
		location: row.location && textFor(ctx, row.location),
		notes: row.notes && textFor(ctx, row.notes),
	};
}

function toView(row: Row, titles: ReadonlyMap<string, string>) {
	return {
		id: row.id,
		title: row.title,
		kind: row.kind,
		status: row.status,
		allDay: row.allDay,
		startsAt: officeIso(row.startsAt),
		endsAt: officeIso(row.endsAt),
		startsOn: officeDate(row.startsAt),
		/** Último dia ocupado, incluído. */
		endsOn: officeDate(new Date(row.endsAt.getTime() - 1)),
		location: row.location,
		videoUrl: row.videoUrl,
		caseId: row.caseId,
		caseTitle: row.caseId ? (titles.get(row.caseId) ?? null) : null,
		notes: row.notes,
		proposedByAgent: row.proposedByClientId !== null,
		createdAt: officeIso(row.createdAt),
	};
}
