import { randomUUID } from "node:crypto";
import type {
	CaseSummary,
	CasesApi,
	NoticeSummary,
	ProceedingSummary,
} from "@rito/contracts";
import type { ModuleDb, Transaction } from "@rito/db";
import {
	AppError,
	assertHuman,
	type CivilDate,
	hideTaxIds,
	notFound,
	type RequestContext,
	systemContext,
	today,
} from "@rito/module-kit";
import {
	and,
	asc,
	count,
	desc,
	eq,
	gte,
	ilike,
	isNotNull,
	isNull,
	lte,
	or,
} from "drizzle-orm";
import {
	noticeCommunications,
	noticeHistory,
	notices,
} from "../persistence/schema.ts";
import type { Clock } from "./clock.ts";
import type { CourtSecrecy } from "./court-secrecy.ts";
import { contentHashOf, isSecret, safeLink } from "./djen-client.ts";
import type { NoticeRow, NoticeStore } from "./notice-store.ts";
import { toPlainText } from "./plain-text.ts";
import { hashOf } from "./unreadable.ts";

export interface NoticeFilter {
	handled?: boolean | undefined;
	courtCode?: string | undefined;
	from?: CivilDate | undefined;
	to?: CivilDate | undefined;
	caseId?: string | undefined;
	proceedingId?: string | undefined;
	text?: string | undefined;
}

export interface ManualNotice {
	courtCode: string;
	cnjNumber: string | null;
	availableOn: CivilDate;
	kind: string;
	court: string | null;
	text: string;
	link: string | null;
}

export interface NoticeDetail {
	notice: NoticeRow;
	communications: (typeof noticeCommunications.$inferSelect)[];
	history: (typeof noticeHistory.$inferSelect)[];
}

const AGENT_BATCH = 50;
const AGENT_MAX_SCAN = 1_000;

export type NoticeService = ReturnType<typeof createNoticeService>;

export function createNoticeService(input: {
	db: ModuleDb;
	cases: CasesApi;
	store: NoticeStore;
	secrecy: CourtSecrecy;
	clock: Clock;
}) {
	const { db, cases, store, secrecy, clock } = input;

	/**
	 * O que este agente de IA pode ver. Se `cases` falhar, o erro sobe e nada aparece: na dúvida, oculta.
	 */
	function agentVisibility(ctx: RequestContext) {
		const system = systemContext(ctx.tenantId, "courts.visibility");
		const byCase = new Map<string, Promise<boolean>>();
		const byCnj = new Map<string, Promise<"visible" | "hidden" | "unknown">>();

		const caseVisible = (id: string) =>
			remember(byCase, id, async () =>
				(await cases.getByIds(ctx, [id])).some((row) => row.id === id),
			);
		const cnjVisibility = (cnj: string) =>
			remember(byCnj, cnj, async () => {
				if (await cases.findProceedingByCnj(ctx, cnj)) return "visible";
				// Some para o agente mas existe para o sistema: é de caso sigiloso não liberado.
				return (await cases.findProceedingByCnj(system, cnj))
					? "hidden"
					: "unknown";
			});

		return async (notice: NoticeRow): Promise<boolean> => {
			if (notice.caseId && !(await caseVisible(notice.caseId))) return false;
			const proceeding = notice.cnjNumber
				? await cnjVisibility(notice.cnjNumber)
				: "unknown";
			if (proceeding === "hidden") return false;
			// Segredo só aparece depois que o caso foi fechado: se está visível, uma pessoa liberou.
			return (
				!notice.secret ||
				(notice.proceedingId !== null && notice.sealReportedAt !== null)
			);
		};
	}

	/** Lista só o que o agente pode ver, sem revelar quantas foram ocultadas. */
	async function listForAgent(
		ctx: RequestContext,
		filter: NoticeFilter,
		limit: number,
	): Promise<{ rows: NoticeRow[]; more: boolean }> {
		const canSee = agentVisibility(ctx);
		const rows: NoticeRow[] = [];
		for (let offset = 0; offset < AGENT_MAX_SCAN; offset += AGENT_BATCH) {
			const batch = await db.run(ctx, ({ tx }) =>
				select(tx, filter, AGENT_BATCH, offset),
			);
			for (const row of batch) {
				if (!(await canSee(row))) continue;
				if (rows.length === limit) return { rows, more: true };
				rows.push(row);
			}
			if (batch.length < AGENT_BATCH) return { rows, more: false };
		}
		return { rows, more: true };
	}

	async function list(
		ctx: RequestContext,
		filter: NoticeFilter,
		limit: number,
	) {
		if (ctx.actor.kind === "agent") return listForAgent(ctx, filter, limit);
		const rows = await db.run(ctx, ({ tx }) =>
			select(tx, filter, limit + 1, 0),
		);
		return { rows: rows.slice(0, limit), more: rows.length > limit };
	}

	async function requireNotice(tx: Transaction, id: string) {
		const [row] = await tx.select().from(notices).where(eq(notices.id, id));
		if (!row) throw notFound("Publicação");
		return row;
	}

	return {
		list,

		async listUnhandled(
			ctx: RequestContext,
			limit: number,
		): Promise<NoticeSummary[]> {
			const { rows } = await list(ctx, { handled: false }, limit);
			return rows.map((row) => toSummary(ctx, row));
		},

		async page(
			ctx: RequestContext,
			filter: NoticeFilter,
			paging: { page: number; pageSize: number },
		) {
			// O total contaria publicação oculta; agente usa `list`.
			assertHuman(ctx, "notice.page");
			return db.run(ctx, async ({ tx }) => {
				const [counted] = await tx
					.select({ total: count() })
					.from(notices)
					.where(matching(filter));
				const rows = await select(
					tx,
					filter,
					paging.pageSize,
					(paging.page - 1) * paging.pageSize,
				);
				return { rows, total: counted?.total ?? 0 };
			});
		},

		async get(ctx: RequestContext, id: string): Promise<NoticeDetail> {
			const detail = await db.run(ctx, async ({ tx }) => ({
				notice: await requireNotice(tx, id),
				communications: await tx
					.select()
					.from(noticeCommunications)
					.where(eq(noticeCommunications.noticeId, id))
					.orderBy(asc(noticeCommunications.id)),
				history: await tx
					.select()
					.from(noticeHistory)
					.where(eq(noticeHistory.noticeId, id))
					.orderBy(asc(noticeHistory.id)),
			}));
			if (
				ctx.actor.kind === "agent" &&
				!(await agentVisibility(ctx)(detail.notice))
			) {
				throw notFound("Publicação");
			}
			return detail;
		},

		/** `version` é a que a pessoa leu: se o tribunal mudou nesse meio-tempo, ela precisa ler de novo. */
		async markHandled(
			ctx: RequestContext,
			id: string,
			data: { version: number; note: string | null },
		): Promise<void> {
			assertHuman(ctx, "notice.handle");
			const { userId } = ctx.actor;
			await db.run(ctx, async ({ tx, audit }) => {
				const [row] = await tx
					.update(notices)
					.set({
						handledAt: clock.now(),
						handledBy: userId,
						handledNote: data.note,
					})
					.where(
						and(
							eq(notices.id, id),
							eq(notices.version, data.version),
							isNull(notices.handledAt),
						),
					)
					.returning();
				if (!row) {
					const current = await requireNotice(tx, id);
					throw new AppError(
						"conflict",
						current.handledAt
							? "Esta publicação já foi marcada como tratada."
							: "O tribunal alterou esta publicação. Leia de novo antes de marcar.",
					);
				}
				await tx.insert(noticeHistory).values({
					tenantId: ctx.tenantId,
					noticeId: id,
					action: "handled",
					userId,
					note: data.note,
				});
				await audit({
					action: "notice.handled",
					entityType: "notice",
					entityId: id,
					summary: `Publicação do ${row.courtCode} foi marcada como tratada.`,
				});
			});
		},

		async markUnhandled(
			ctx: RequestContext,
			id: string,
			note: string | null,
		): Promise<void> {
			assertHuman(ctx, "notice.unhandle");
			const { userId } = ctx.actor;
			await db.run(ctx, async ({ tx, audit }) => {
				const [row] = await tx
					.update(notices)
					.set({ handledAt: null, handledBy: null, handledNote: null })
					.where(and(eq(notices.id, id), isNotNull(notices.handledAt)))
					.returning();
				if (!row) {
					await requireNotice(tx, id);
					throw new AppError(
						"conflict",
						"Esta publicação já está como não tratada.",
					);
				}
				await tx.insert(noticeHistory).values({
					tenantId: ctx.tenantId,
					noticeId: id,
					action: "unhandled",
					userId,
					note,
				});
				await audit({
					action: "notice.unhandled",
					entityType: "notice",
					entityId: id,
					summary: `Publicação do ${row.courtCode} voltou para não tratada.`,
				});
			});
		},

		/** Vínculo escolhido por uma pessoa: vale mais que o automático, inclusive o "sem caso". */
		async link(
			ctx: RequestContext,
			id: string,
			target: { caseId: string | null; proceedingId: string | null },
		): Promise<void> {
			assertHuman(ctx, "notice.link");
			const { userId } = ctx.actor;
			if (target.proceedingId) {
				const owner = target.caseId
					? await cases.require(ctx, target.caseId)
					: null;
				assertProceedingOf(owner, target.proceedingId);
			} else if (target.caseId) {
				await cases.require(ctx, target.caseId);
			}
			await db.run(ctx, async ({ tx, audit }) => {
				const [row] = await tx
					.update(notices)
					.set({ ...target, linkedBy: userId, sealReportedAt: null })
					.where(eq(notices.id, id))
					.returning();
				if (!row) throw notFound("Publicação");
				await tx.insert(noticeHistory).values({
					tenantId: ctx.tenantId,
					noticeId: id,
					action: "linked",
					userId,
				});
				await audit({
					action: "notice.linked",
					entityType: "notice",
					entityId: id,
					summary: target.caseId
						? "Publicação foi vinculada a um caso."
						: "Publicação foi desvinculada do caso.",
				});
			});
			await secrecy.reportPending(ctx);
		},

		/** Publicação achada fora das consultas automáticas. Segue o mesmo caminho, inclusive o do prazo. */
		async register(ctx: RequestContext, data: ManualNotice): Promise<string> {
			assertHuman(ctx, "notice.create");
			if (data.availableOn > today(clock.now())) {
				throw new AppError(
					"invalid_input",
					"A data de disponibilização não pode ser no futuro.",
				);
			}
			if (data.link && !safeLink(data.link)) {
				throw new AppError(
					"invalid_input",
					"O link precisa começar com https.",
				);
			}
			const text = toPlainText(data.text);
			const externalId = randomUUID();
			const prepared = await store.prepare(ctx, [
				{
					...data,
					text,
					externalId,
					certificateHash: null,
					number: null,
					rawNumber: data.cnjNumber,
					documentType: null,
					className: null,
					medium: null,
					recipients: [],
					lawyers: [],
					contentHash: contentHashOf(text),
					rawHash: hashOf(data.availableOn, data.cnjNumber, data.kind, text),
					secret: isSecret(text),
					cancelled: false,
					cancelledOn: null,
					cancelReason: null,
				},
			]);
			return db.run(ctx, async (uow) => {
				const added = await store.save(ctx, uow, "manual", prepared);
				if (added === 0) {
					throw new AppError("conflict", "Esta publicação já está no Rito.");
				}
				const [row] = await uow.tx
					.select({ id: noticeCommunications.noticeId })
					.from(noticeCommunications)
					.where(
						and(
							eq(noticeCommunications.source, "manual"),
							eq(noticeCommunications.externalId, externalId),
						),
					);
				if (!row) throw new Error("manual notice was not stored");
				await uow.audit({
					action: "notice.created",
					entityType: "notice",
					entityId: row.id,
					summary: `Publicação do ${data.courtCode} foi cadastrada à mão.`,
				});
				return row.id;
			});
		},
	};
}

function assertProceedingOf(
	owner: CaseSummary | null,
	proceedingId: string,
): asserts owner is CaseSummary {
	const belongs = owner?.proceedings.some(
		(proceeding: ProceedingSummary) => proceeding.id === proceedingId,
	);
	if (!belongs) {
		throw new AppError("invalid_input", "O processo não é deste caso.");
	}
}

function matching(filter: NoticeFilter) {
	const pattern = filter.text
		? `%${filter.text.replace(/[\\%_]/g, "\\$&")}%`
		: null;
	const digits = filter.text?.replace(/[.\-\s]/g, "") ?? "";
	return and(
		filter.handled === undefined
			? undefined
			: filter.handled
				? isNotNull(notices.handledAt)
				: isNull(notices.handledAt),
		filter.courtCode ? eq(notices.courtCode, filter.courtCode) : undefined,
		filter.from ? gte(notices.availableOn, filter.from) : undefined,
		filter.to ? lte(notices.availableOn, filter.to) : undefined,
		filter.caseId ? eq(notices.caseId, filter.caseId) : undefined,
		filter.proceedingId
			? eq(notices.proceedingId, filter.proceedingId)
			: undefined,
		pattern
			? or(
					ilike(notices.text, pattern),
					ilike(notices.court, pattern),
					ilike(notices.kind, pattern),
					/^\d{4,20}$/.test(digits)
						? ilike(notices.cnjNumber, `%${digits}%`)
						: undefined,
				)
			: undefined,
	);
}

const select = (
	tx: Transaction,
	filter: NoticeFilter,
	limit: number,
	offset: number,
) =>
	tx
		.select()
		.from(notices)
		.where(matching(filter))
		.orderBy(desc(notices.availableOn), desc(notices.id))
		.limit(limit)
		.offset(offset);

const EXCERPT_LENGTH = 280;

function excerptOf(text: string): string {
	const line = text.replace(/\s+/g, " ").trim();
	return line.length > EXCERPT_LENGTH
		? `${line.slice(0, EXCERPT_LENGTH).trimEnd()}…`
		: line;
}

/** Texto como este autor pode ver: agente de IA não recebe CPF nem CNPJ. */
export const textFor = (ctx: RequestContext, text: string) =>
	ctx.actor.kind === "agent" ? hideTaxIds(text) : text;

export function toSummary(ctx: RequestContext, row: NoticeRow): NoticeSummary {
	return {
		id: row.id,
		courtCode: row.courtCode,
		cnjNumber: row.cnjNumber,
		caseId: row.caseId,
		availableOn: row.availableOn,
		publishedOn: row.publishedOn,
		kind: row.kind,
		handled: row.handledAt !== null,
		excerpt: excerptOf(textFor(ctx, row.text)),
	};
}

function remember<T>(
	cache: Map<string, Promise<T>>,
	key: string,
	load: () => Promise<T>,
): Promise<T> {
	const known = cache.get(key);
	if (known) return known;
	const loading = load();
	cache.set(key, loading);
	return loading;
}
