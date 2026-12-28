import { randomUUID } from "node:crypto";
import {
	type CaseSummary,
	type CasesApi,
	type NoticeSummary,
	noticeHandled,
	type ProceedingSummary,
} from "@rito/contracts";
import type { ModuleDb, Transaction } from "@rito/db";
import {
	AppError,
	addDays,
	assertHuman,
	type CivilDate,
	hideTaxIds,
	type Logger,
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
	inArray,
	isNotNull,
	isNull,
	lte,
	or,
} from "drizzle-orm";
import {
	type NoticeDismiss,
	noticeCommunications,
	noticeHistory,
	notices,
} from "../../database/schema/index.ts";
import type { Clock } from "./clock.ts";
import type { CourtSecrecy } from "./court-secrecy.ts";
import { contentHashOf, isSecret, safeLink } from "./djen-client.ts";
import {
	type NoticeRow,
	type NoticeStore,
	recordLink,
} from "./notice-store.ts";
import { normalized, toPlainText } from "./plain-text.ts";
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

/** `withheld`: o autor só pode saber que a publicação existe, e o resto da linha já vem apagado. */
export interface NoticeView {
	notice: NoticeRow;
	withheld: boolean;
}

export interface NoticeDetail extends NoticeView {
	caseTitle: string | null;
	communications: (typeof noticeCommunications.$inferSelect)[];
	history: (typeof noticeHistory.$inferSelect)[];
}

/** O que o agente recebe no lugar do conteúdo de publicação sem caso. */
export const WITHHELD =
	"Publicação ainda sem caso, então ninguém disse se o assunto é sigiloso. Peça à pessoa para vincular a publicação a um caso na tela do Rito; depois disso o conteúdo aparece aqui.";

/** Marcar em massa é para o que é antigo; o recente se lê uma a uma. */
const OLDER_THAN_DAYS = 5;
const OLDER_BATCH = 500;

const AGENT_BATCH = 50;
const AGENT_MAX_SCAN = 1_000;

export type NoticeService = ReturnType<typeof createNoticeService>;

export function createNoticeService(input: {
	db: ModuleDb;
	cases: CasesApi;
	store: NoticeStore;
	secrecy: CourtSecrecy;
	clock: Clock;
	logger: Logger;
}) {
	const { db, cases, store, secrecy, clock, logger } = input;

	/**
	 * O que este agente de IA pode ver; `null` é nem saber que existe. Se `cases` falhar, o erro sobe e nada
	 * aparece: na dúvida, oculta.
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

		return async (notice: NoticeRow): Promise<NoticeView | null> => {
			if (notice.caseId && !(await caseVisible(notice.caseId))) return null;
			const proceeding = notice.cnjNumber
				? await cnjVisibility(notice.cnjNumber)
				: "unknown";
			if (proceeding === "hidden") return null;
			// Segredo só aparece depois que o caso foi fechado: se está visível, uma pessoa liberou.
			const released =
				notice.proceedingId !== null && notice.sealReportedAt !== null;
			if (notice.secret && !released) return null;
			return notice.caseId
				? { notice, withheld: false }
				: { notice: withhold(notice), withheld: true };
		};
	}

	/**
	 * Lista só o que o agente pode ver, sem revelar quantas foram ocultadas. A busca por texto compara com o que
	 * ele recebe, já sem CPF: comparar com o original deixaria descobrir o CPF por tentativas.
	 */
	async function listForAgent(
		ctx: RequestContext,
		{ text, ...filter }: NoticeFilter,
		limit: number,
	): Promise<{ items: NoticeView[]; more: boolean; unsearched: boolean }> {
		const view = agentVisibility(ctx);
		const items: NoticeView[] = [];
		let unsearched = false;
		for (let offset = 0; offset < AGENT_MAX_SCAN; offset += AGENT_BATCH) {
			const batch = await db.run(ctx, ({ tx }) =>
				select(tx, filter, AGENT_BATCH, offset),
			);
			for (const row of batch) {
				const visible = await view(row);
				if (!visible) continue;
				if (text !== undefined) {
					if (visible.withheld) unsearched = true;
					if (visible.withheld || !mentions(ctx, visible.notice, text)) {
						continue;
					}
				}
				if (items.length === limit) return { items, more: true, unsearched };
				items.push(visible);
			}
			if (batch.length < AGENT_BATCH) {
				return { items, more: false, unsearched };
			}
		}
		return { items, more: true, unsearched };
	}

	/** `unsearched`: há publicação sem caso que a busca por texto não olhou. */
	async function list(
		ctx: RequestContext,
		filter: NoticeFilter,
		limit: number,
	): Promise<{ items: NoticeView[]; more: boolean; unsearched: boolean }> {
		if (ctx.actor.kind === "agent") return listForAgent(ctx, filter, limit);
		const rows = await db.run(ctx, ({ tx }) =>
			select(tx, filter, limit + 1, 0),
		);
		return {
			items: rows
				.slice(0, limit)
				.map((notice) => ({ notice, withheld: false })),
			more: rows.length > limit,
			unsearched: false,
		};
	}

	/** Só enfeita a lista: se `cases` falhar, as publicações aparecem sem o título. */
	async function caseTitles(
		ctx: RequestContext,
		rows: readonly NoticeRow[],
	): Promise<Map<string, string>> {
		const ids = new Set(
			rows.flatMap((row) => (row.caseId ? [row.caseId] : [])),
		);
		if (ids.size === 0) return new Map();
		try {
			const found = await cases.getByIds(ctx, [...ids]);
			return new Map(found.map(({ id, title }) => [id, title]));
		} catch (error) {
			logger.error({ err: error }, "case titles unavailable");
			return new Map();
		}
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
			const { items } = await list(ctx, { handled: false }, limit);
			return items.map(({ notice }) => toSummary(ctx, notice));
		},

		async page(
			ctx: RequestContext,
			filter: NoticeFilter,
			paging: { page: number; pageSize: number },
		) {
			// O total contaria publicação oculta; agente usa `list`.
			assertHuman(ctx, "notice.page");
			const { rows, total } = await db.run(ctx, async ({ tx }) => {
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
			const titles = await caseTitles(ctx, rows);
			const titleOf = ({ caseId }: NoticeRow) =>
				caseId ? (titles.get(caseId) ?? null) : null;
			return {
				rows: rows.map((notice) => ({ notice, caseTitle: titleOf(notice) })),
				total,
			};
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
			const { notice } = detail;
			const view =
				ctx.actor.kind === "agent"
					? await agentVisibility(ctx)(notice)
					: { notice, withheld: false };
			if (!view) throw notFound("Publicação");
			if (view.withheld) {
				return { ...view, caseTitle: null, communications: [], history: [] };
			}
			const titles = await caseTitles(ctx, [notice]);
			const caseTitle = notice.caseId
				? (titles.get(notice.caseId) ?? null)
				: null;
			return { ...detail, ...view, caseTitle };
		},

		/** `version` é a que a pessoa leu: se o tribunal mudou nesse meio-tempo, ela precisa ler de novo. */
		async markHandled(
			ctx: RequestContext,
			id: string,
			data: { version: number; note: string | null; dismiss: NoticeDismiss },
		): Promise<void> {
			assertHuman(ctx, "notice.handle");
			const { userId } = ctx.actor;
			await db.run(ctx, async ({ tx, publish, audit }) => {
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
					dismiss: data.dismiss,
				});
				await publish(noticeHandled, { noticeId: id, dismiss: data.dismiss });
				await audit({
					action: "notice.handled",
					entityType: "notice",
					entityId: id,
					summary: `${nameOf(row)} foi marcada como tratada.`,
				});
			});
		},

		/** Quantas publicações antigas `handleOlder` marcaria, para a pessoa conferir antes. */
		async previewOlder(ctx: RequestContext, availableThrough: CivilDate) {
			assertHuman(ctx, "notice.preview_older");
			assertOld(availableThrough, today(clock.now()));
			const rows = await db.run(ctx, ({ tx }) =>
				selectOlder(tx, availableThrough),
			);
			const days = rows.map((row) => row.availableOn).sort();
			return {
				count: rows.length,
				firstAvailableOn: days[0] ?? null,
				lastAvailableOn: days.at(-1) ?? null,
				fingerprint: fingerprintOf(rows),
			};
		},

		/**
		 * Primeiro dia de uso: a pessoa já cuidou das publicações antigas antes de ter o Rito. Ou marca exatamente
		 * as que ela conferiu, na versão que ela conferiu, ou não marca nenhuma.
		 */
		async handleOlder(
			ctx: RequestContext,
			data: {
				availableThrough: CivilDate;
				/** De `previewOlder`. */
				fingerprint: string;
				dismiss: NoticeDismiss;
			},
		): Promise<number> {
			assertHuman(ctx, "notice.handle_older");
			const { userId } = ctx.actor;
			const { availableThrough, fingerprint, dismiss } = data;
			assertOld(availableThrough, today(clock.now()));
			const until = availableThrough.split("-").reverse().join("/");
			const note = `Marcada junto com as publicações até ${until}.`;
			return db.run(ctx, async ({ tx, publish, audit }) => {
				const rows = await selectOlder(tx, availableThrough).for("update");
				if (fingerprintOf(rows) !== fingerprint) {
					throw new AppError(
						"conflict",
						"As publicações mudaram desde que você conferiu. Veja de novo antes de marcar.",
					);
				}
				for (let at = 0; at < rows.length; at += OLDER_BATCH) {
					const ids = rows.slice(at, at + OLDER_BATCH).map(({ id }) => id);
					await tx
						.update(notices)
						.set({
							handledAt: clock.now(),
							handledBy: userId,
							handledNote: note,
						})
						.where(inArray(notices.id, ids));
					await tx.insert(noticeHistory).values(
						ids.map((noticeId) => ({
							tenantId: ctx.tenantId,
							noticeId,
							action: "handled" as const,
							userId,
							note,
							dismiss,
						})),
					);
				}
				for (const { id } of rows) {
					await publish(noticeHandled, { noticeId: id, dismiss });
				}
				if (rows.length > 0) {
					await audit({
						action: "notice.older_handled",
						entityType: "notice",
						entityId: null,
						summary: `${rows.length} publicação(ões) disponibilizada(s) até ${until} foram marcadas como tratadas de uma vez.`,
					});
				}
				return rows.length;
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
					summary: `${nameOf(row)} voltou para não tratada.`,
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
			await db.run(ctx, async (uow) => {
				const [before] = await uow.tx
					.select()
					.from(notices)
					.where(eq(notices.id, id))
					.for("update");
				if (!before) throw notFound("Publicação");
				const changed =
					before.caseId !== target.caseId ||
					before.proceedingId !== target.proceedingId;
				const [after] = await uow.tx
					.update(notices)
					.set({
						...target,
						linkedBy: userId,
						...(changed ? { sealReportedAt: null } : {}),
					})
					.where(eq(notices.id, id))
					.returning();
				if (!after) throw notFound("Publicação");
				// Confirmar o vínculo automático também é escolha: a partir daí o número do processo não o muda.
				if (!changed && before.linkedBy) return;
				await recordLink(ctx, uow, after, userId);
				await uow.audit({
					action: target.caseId ? "notice.linked" : "notice.unlinked",
					entityType: "notice",
					entityId: id,
					summary: target.caseId
						? `${nameOf(after)} foi vinculada a um caso.`
						: `${nameOf(after)} foi desvinculada do caso.`,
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
					summary: `${nameOf(data)} foi cadastrada à mão.`,
				});
				return row.id;
			});
		},
	};
}

const selectOlder = (tx: Transaction, availableThrough: CivilDate) =>
	tx
		.select({
			id: notices.id,
			version: notices.version,
			availableOn: notices.availableOn,
		})
		.from(notices)
		.where(matching({ handled: false, to: availableThrough }))
		.orderBy(asc(notices.id));

/** Muda se uma publicação entra, sai ou é alterada pelo tribunal. */
const fingerprintOf = (rows: readonly { id: string; version: number }[]) =>
	hashOf(...rows.map(({ id, version }) => `${id}:${version}`));

/** Como a publicação aparece na trilha: pelo processo, ou só pelo tribunal se não houver número. */
const nameOf = (notice: { courtCode: string; cnjNumber: string | null }) =>
	notice.cnjNumber
		? `Publicação do processo ${notice.cnjNumber.replace(
				/^(\d{7})(\d{2})(\d{4})(\d)(\d{2})(\d{4})$/,
				"$1-$2.$3.$4.$5.$6",
			)} (${notice.courtCode})`
		: `Publicação do ${notice.courtCode}`;

function assertOld(availableThrough: CivilDate, now: CivilDate) {
	if (availableThrough <= addDays(now, -OLDER_THAN_DAYS)) return;
	throw new AppError(
		"invalid_input",
		`Só dá para marcar de uma vez publicações de ${OLDER_THAN_DAYS} dias atrás ou mais antigas. As recentes precisam ser lidas uma a uma.`,
	);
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

/** Apaga tudo o que diz de que se trata: ficam datas, tribunal e situação. */
const withhold = (notice: NoticeRow): NoticeRow => ({
	...notice,
	cnjNumber: null,
	rawNumber: null,
	kind: "Publicação",
	documentType: null,
	className: null,
	medium: null,
	court: null,
	link: null,
	dateWarnings: [],
	text: WITHHELD,
});

function mentions(ctx: RequestContext, notice: NoticeRow, text: string) {
	const wanted = normalized(text);
	const digits = text.replace(/[.\-\s]/g, "");
	return (
		[notice.text, notice.court ?? "", notice.kind].some((field) =>
			normalized(textFor(ctx, field)).includes(wanted),
		) ||
		(/^\d{4,20}$/.test(digits) && notice.cnjNumber?.includes(digits) === true)
	);
}

/** "Confira se é sua." Ligada a um caso, já se sabe que é do escritório. */
export const isDoubtful = (notice: NoticeRow) =>
	notice.ownershipDoubtful && notice.caseId === null;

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
