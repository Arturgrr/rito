import {
	type CaseSummary,
	type CasesApi,
	type ClientSummary,
	type ClientsApi,
	caseClosed,
	caseCreated,
} from "@rito/contracts";
import type { ModuleDb, Transaction } from "@rito/db";
import {
	AppError,
	assertHuman,
	assertNotAgent,
	hideTaxIds,
	type Logger,
	type RequestContext,
} from "@rito/module-kit";
import {
	and,
	desc,
	eq,
	inArray,
	ne,
	notInArray,
	or,
	type SQL,
	sql,
} from "drizzle-orm";
import { unionAll } from "drizzle-orm/pg-core";
import {
	caseClients,
	cases,
	movements,
	notes,
	proceedings,
} from "../database/schema/index.ts";
import { isVisibleToAgents, visibleTo } from "./agent-visibility.ts";
import {
	type LoadedCase,
	loadCases,
	lockCase,
	requireCase,
	toCaseSummary,
	toMovement,
	toProceedingDetail,
} from "./case-store.ts";
import { onlyDigits } from "./cnj.ts";
import { createProceedingService } from "./proceeding-service.ts";
import { caseLabel, normalize, textFor } from "./text.ts";

type NoteRow = typeof notes.$inferSelect;

/** Encerrar e reabrir têm ação própria; as outras situações a pessoa troca à vontade. */
export type OpenStatus = Exclude<CaseSummary["status"], "closed">;

export interface CaseInput {
	title: string;
	area: CaseSummary["area"];
	status?: OpenStatus;
	clientIds?: string[];
	opposingParty?: string | null;
	description?: string | null;
	urgencyNotes?: string | null;
}

export interface CaseFilter {
	query?: string;
	status?: CaseSummary["status"];
	area?: CaseSummary["area"];
	clientId?: string;
	page: number;
	pageSize: number;
}

const CLIENT_MATCHES = 50;

export function createCaseService(input: {
	db: ModuleDb;
	clients: ClientsApi;
	logger: Logger;
}) {
	const { clients, logger } = input;
	const { run } = input.db;
	const proceedingService = createProceedingService(run);

	/** Se o módulo de clientes falhar, o caso continua abrindo, só que sem os nomes. */
	async function clientNames(
		ctx: RequestContext,
		ids: readonly string[],
	): Promise<Map<string, ClientSummary>> {
		if (ids.length === 0) return new Map();
		try {
			const found = await clients.getByIds(ctx, [...new Set(ids)]);
			return new Map(found.map((client) => [client.id, client]));
		} catch (error) {
			logger.warn({ err: error }, "client names unavailable");
			return new Map();
		}
	}

	async function searchCondition(
		ctx: RequestContext,
		query: string,
	): Promise<SQL | undefined> {
		const words = normalize(query).split(" ").filter(Boolean).slice(0, 10);
		if (words.length === 0) return sql`false`;
		const conditions = [
			and(
				...words.map(
					(word) => sql`position(${word} in ${cases.searchText}) > 0`,
				),
			),
		];
		const digits = onlyDigits(query);
		if (digits.length >= 4 && /^[\d.\-\s]+$/.test(query)) {
			conditions.push(
				sql`exists (select 1 from ${proceedings} where ${proceedings.caseId} = ${cases.id} and position(${digits} in ${proceedings.cnjNumber}) > 0)`,
			);
		}
		const clientIds = await clients
			.search(ctx, query, CLIENT_MATCHES)
			.then((found) => found.map((client) => client.id))
			.catch((error: unknown) => {
				logger.warn({ err: error }, "case search without client names");
				return [];
			});
		if (clientIds.length > 0) conditions.push(ofClients(clientIds));
		return or(...conditions);
	}

	async function assertClientsUsable(
		ctx: RequestContext,
		ids: readonly string[],
	) {
		if (ids.length === 0) return;
		const found = await clients.getByIds(ctx, ids);
		if (ids.some((id) => !found.some((client) => client.id === id))) {
			throw invalidClients("Cliente não encontrado.");
		}
		if (found.some((client) => client.archived)) {
			throw invalidClients(
				"Este cliente está arquivado. Tire do arquivo antes de usar no caso.",
			);
		}
	}

	async function withClientNames(ctx: RequestContext, loaded: LoadedCase[]) {
		const names = await clientNames(
			ctx,
			loaded.flatMap((item) => item.clientIds),
		);
		return loaded.map((item) => ({
			...toCaseSummary(ctx, item),
			clients: item.clientIds.map((id) => ({
				id,
				name: names.get(id)?.name ?? null,
			})),
			opposingParty: textFor(ctx).showNullable(item.row.opposingParty),
			urgencyNotes: textFor(ctx).showNullable(item.row.urgencyNotes),
			visibleToAgents: isVisibleToAgents(
				item.row.agentAccess,
				item.proceedings,
			),
			updatedAt: item.row.updatedAt.toISOString(),
		}));
	}

	async function toDetail(ctx: RequestContext, loaded: LoadedCase) {
		const [listed] = await withClientNames(ctx, [loaded]);
		if (!listed) throw new Error("case detail lost its row");
		return {
			...listed,
			proceedings: loaded.proceedings.map(toProceedingDetail),
			description: textFor(ctx).showNullable(loaded.row.description),
			agentAccess: loaded.row.agentAccess,
			closedAt: loaded.row.closedAt?.toISOString() ?? null,
			createdAt: loaded.row.createdAt.toISOString(),
		};
	}

	const summaries = (
		ctx: RequestContext,
		where: SQL | undefined,
		page?: { limit: number; offset: number },
	) =>
		run(ctx, async ({ tx }) =>
			(await loadCases(tx, ctx, where, page)).map((item) =>
				toCaseSummary(ctx, item),
			),
		);

	const api: CasesApi = {
		...proceedingService.api,
		getByIds: async (ctx, ids) =>
			ids.length === 0 ? [] : summaries(ctx, inArray(cases.id, [...ids])),
		require: (ctx, id) =>
			run(ctx, async ({ tx }) =>
				toCaseSummary(ctx, await requireCase(tx, ctx, id)),
			),
		search: async (ctx, query, limit) =>
			summaries(ctx, await searchCondition(ctx, query), { limit, offset: 0 }),
		listByClient: (ctx, clientId) => summaries(ctx, ofClients([clientId])),
	};

	return {
		api,
		proceedings: proceedingService,

		async list(ctx: RequestContext, filter: CaseFilter) {
			const where = and(
				filter.query ? await searchCondition(ctx, filter.query) : undefined,
				filter.status && eq(cases.status, filter.status),
				filter.area && eq(cases.area, filter.area),
				filter.clientId ? ofClients([filter.clientId]) : undefined,
			);
			const { loaded, total } = await run(ctx, async ({ tx }) => ({
				loaded: await loadCases(tx, ctx, where, {
					limit: filter.pageSize,
					offset: (filter.page - 1) * filter.pageSize,
				}),
				total: await tx.$count(cases, and(where, visibleTo(ctx))),
			}));
			return {
				items: await withClientNames(ctx, loaded),
				total,
				page: filter.page,
				pageSize: filter.pageSize,
			};
		},

		async get(ctx: RequestContext, id: string) {
			const loaded = await run(ctx, ({ tx }) => requireCase(tx, ctx, id));
			return toDetail(ctx, loaded);
		},

		async create(ctx: RequestContext, data: CaseInput) {
			assertHuman(ctx, "case.create");
			const clientIds = [...new Set(data.clientIds ?? [])];
			await assertClientsUsable(ctx, clientIds);
			const loaded = await run(ctx, async ({ tx, publish, audit }) => {
				const [row] = await tx
					.insert(cases)
					.values({
						tenantId: ctx.tenantId,
						title: data.title,
						searchText: searchable(data.title, data.opposingParty),
						area: data.area,
						status: data.status ?? "prospect",
						opposingParty: data.opposingParty,
						description: data.description,
						urgencyNotes: data.urgencyNotes,
					})
					.returning({ id: cases.id });
				if (!row) throw new Error("case insert returned nothing");
				await linkClients(tx, ctx, row.id, clientIds);
				await publish(caseCreated, { caseId: row.id });
				await audit({
					action: "case.created",
					entityType: "case",
					entityId: row.id,
					summary: `Caso ${caseLabel(data.title)} aberto.`,
				});
				return requireCase(tx, ctx, row.id);
			});
			return toDetail(ctx, loaded);
		},

		async update(ctx: RequestContext, id: string, patch: Partial<CaseInput>) {
			assertHuman(ctx, "case.update");
			const { clientIds, ...fields } = patch;
			const wanted = clientIds && [...new Set(clientIds)];
			if (wanted) {
				const current = await api.require(ctx, id);
				// Cliente que já estava no caso continua valendo mesmo arquivado.
				await assertClientsUsable(
					ctx,
					wanted.filter((clientId) => !current.clientIds.includes(clientId)),
				);
			}
			const loaded = await run(ctx, async ({ tx, audit }) => {
				const current = await lockCase(tx, id);
				if (current.status === "closed" && fields.status) {
					throw new AppError(
						"conflict",
						"Este caso está encerrado. Reabra o caso para mudar a situação.",
					);
				}
				await tx
					.update(cases)
					.set({
						...fields,
						searchText: searchable(
							fields.title ?? current.title,
							fields.opposingParty === undefined
								? current.opposingParty
								: fields.opposingParty,
						),
					})
					.where(eq(cases.id, id));
				if (wanted) {
					await tx
						.delete(caseClients)
						.where(
							and(
								eq(caseClients.caseId, id),
								notInArray(caseClients.clientId, wanted),
							),
						);
					await linkClients(tx, ctx, id, wanted);
				}
				await audit({
					action: "case.updated",
					entityType: "case",
					entityId: id,
					summary: `Dados do caso ${caseLabel(fields.title ?? current.title)} alterados.`,
				});
				return requireCase(tx, ctx, id);
			});
			return toDetail(ctx, loaded);
		},

		async close(ctx: RequestContext, id: string) {
			assertHuman(ctx, "case.close");
			const loaded = await run(ctx, async ({ tx, publish, audit }) => {
				const [row] = await tx
					.update(cases)
					.set({ status: "closed", closedAt: new Date() })
					.where(and(eq(cases.id, id), ne(cases.status, "closed")))
					.returning({ title: cases.title });
				if (!row) {
					await requireCase(tx, ctx, id);
					throw new AppError("conflict", "Este caso já está encerrado.");
				}
				await publish(caseClosed, { caseId: id });
				await audit({
					action: "case.closed",
					entityType: "case",
					entityId: id,
					summary: `Caso ${caseLabel(row.title)} encerrado.`,
				});
				return requireCase(tx, ctx, id);
			});
			return toDetail(ctx, loaded);
		},

		async reopen(ctx: RequestContext, id: string) {
			assertHuman(ctx, "case.reopen");
			const loaded = await run(ctx, async ({ tx, audit }) => {
				const [row] = await tx
					.update(cases)
					.set({ status: "active", closedAt: null })
					.where(and(eq(cases.id, id), eq(cases.status, "closed")))
					.returning({ title: cases.title });
				if (!row) {
					await requireCase(tx, ctx, id);
					throw new AppError("conflict", "Este caso não está encerrado.");
				}
				await audit({
					action: "case.reopened",
					entityType: "case",
					entityId: id,
					summary: `Caso ${caseLabel(row.title)} reaberto.`,
				});
				return requireCase(tx, ctx, id);
			});
			return toDetail(ctx, loaded);
		},

		/** Única ação que deixa um agente de IA ver um caso com segredo de justiça. */
		async setAgentAccess(ctx: RequestContext, id: string, allowed: boolean) {
			assertHuman(ctx, "case.set_agent_access");
			const loaded = await run(ctx, async ({ tx, audit }) => {
				await lockCase(tx, id);
				const current = await requireCase(tx, ctx, id);
				const hasSealed = current.proceedings.some(({ sealed }) => sealed);
				// Sem segredo hoje, "liberar" volta ao padrão: um segredo que surgir depois ainda esconde o caso.
				const title = caseLabel(current.row.title);
				const whenAllowed = hasSealed ? "released" : "default";
				await tx
					.update(cases)
					.set({ agentAccess: allowed ? whenAllowed : "blocked" })
					.where(eq(cases.id, id));
				await audit({
					action: allowed ? "case.agent_released" : "case.agent_blocked",
					entityType: "case",
					entityId: id,
					summary: allowed
						? `Caso ${title} liberado para agentes de IA${hasSealed ? ", mesmo com segredo de justiça" : ""}.`
						: `Caso ${title} escondido dos agentes de IA.`,
				});
				return requireCase(tx, ctx, id);
			});
			return toDetail(ctx, loaded);
		},

		/** Agente também pode anotar; a autoria vem do contexto, nunca de quem chama. */
		async addNote(ctx: RequestContext, caseId: string, body: string) {
			const { actor } = ctx;
			if (actor.kind === "system") {
				throw new AppError("forbidden", "Rotina automática não faz anotação.");
			}
			return run(ctx, async ({ tx, audit }) => {
				const parent = await requireCase(tx, ctx, caseId);
				const title = caseLabel(parent.row.title);
				const [row] = await tx
					.insert(notes)
					.values({
						tenantId: ctx.tenantId,
						caseId,
						authorKind: actor.kind,
						authorUserId: actor.userId,
						agentClientId: actor.kind === "agent" ? actor.clientId : null,
						body,
					})
					.returning();
				if (!row) throw new Error("note insert returned nothing");
				await audit({
					action: "case_note.created",
					entityType: "case",
					entityId: caseId,
					summary:
						actor.kind === "agent"
							? `Agente de IA anotou no caso ${title}.`
							: `Anotação incluída no caso ${title}.`,
				});
				return toNote(ctx, row);
			});
		},

		async recentNotes(ctx: RequestContext, caseId: string, limit: number) {
			return run(ctx, async ({ tx }) => {
				await requireCase(tx, ctx, caseId);
				const rows = await tx
					.select()
					.from(notes)
					.where(eq(notes.caseId, caseId))
					.orderBy(desc(notes.createdAt), desc(notes.id))
					.limit(limit);
				return rows.map((row) => toNote(ctx, row));
			});
		},

		/** Anotações e andamentos juntos, do mais novo para o mais antigo. */
		async timeline(
			ctx: RequestContext,
			caseId: string,
			page: { page: number; pageSize: number },
		) {
			assertNotAgent(ctx, "case.read_timeline");
			return run(ctx, async ({ tx }) => {
				await requireCase(tx, ctx, caseId);
				const noteOfCase = eq(notes.caseId, caseId);
				const movementOfCase = inArray(
					movements.proceedingId,
					tx
						.select({ id: proceedings.id })
						.from(proceedings)
						.where(eq(proceedings.caseId, caseId)),
				);
				const index = await unionAll(
					tx
						.select({ id: notes.id, at: notes.createdAt })
						.from(notes)
						.where(noteOfCase),
					tx
						.select({ id: movements.id, at: movements.occurredAt })
						.from(movements)
						.where(movementOfCase),
				)
					.orderBy(sql`2 desc, 1 desc`)
					.limit(page.pageSize)
					.offset((page.page - 1) * page.pageSize);
				const ids = index.map((entry) => entry.id);
				const entries = new Map<string, TimelineEntry>();
				if (ids.length > 0) {
					for (const row of await tx
						.select()
						.from(notes)
						.where(inArray(notes.id, ids))) {
						entries.set(row.id, { kind: "note", ...toNote(ctx, row) });
					}
					for (const row of await tx
						.select()
						.from(movements)
						.where(inArray(movements.id, ids))) {
						entries.set(row.id, { kind: "movement", ...toMovement(ctx, row) });
					}
				}
				return {
					items: ids.flatMap((id) => entries.get(id) ?? []),
					total:
						(await tx.$count(notes, noteOfCase)) +
						(await tx.$count(movements, movementOfCase)),
					...page,
				};
			});
		},
	};
}

export type CaseService = ReturnType<typeof createCaseService>;

type TimelineEntry =
	| ({ kind: "note" } & ReturnType<typeof toNote>)
	| ({ kind: "movement" } & ReturnType<typeof toMovement>);

function toNote(ctx: RequestContext, row: NoteRow) {
	return {
		id: row.id,
		occurredAt: row.createdAt.toISOString(),
		body: textFor(ctx).show(row.body),
		writtenByAi: row.authorKind === "agent",
		authorUserId: row.authorUserId,
	};
}

const ofClients = (clientIds: string[]) =>
	inArray(
		cases.id,
		sql`(select ${caseClients.caseId} from ${caseClients} where ${inArray(caseClients.clientId, clientIds)})`,
	);

async function linkClients(
	tx: Transaction,
	ctx: RequestContext,
	caseId: string,
	clientIds: readonly string[],
) {
	if (clientIds.length === 0) return;
	await tx
		.insert(caseClients)
		.values(
			clientIds.map((clientId) => ({
				tenantId: ctx.tenantId,
				caseId,
				clientId,
			})),
		)
		.onConflictDoNothing();
}

const searchable = (title: string, opposingParty: string | null | undefined) =>
	normalize(hideTaxIds(`${title} ${opposingParty ?? ""}`));

function invalidClients(message: string): AppError {
	return new AppError("invalid_input", message, {
		fields: [{ path: "/clientIds", message }],
	});
}
