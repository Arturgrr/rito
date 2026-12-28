import { randomUUID } from "node:crypto";
import {
	type CasesApi,
	type Movement,
	movementsAdded,
	proceedingRegistered,
} from "@rito/contracts";
import type { ModuleDb, UnitOfWork } from "@rito/db";
import {
	AppError,
	assertHuman,
	assertNotAgent,
	notFound,
	type RequestContext,
	today,
} from "@rito/module-kit";
import { desc, eq } from "drizzle-orm";
import { cases, movements, proceedings } from "../persistence/schema.ts";
import {
	type CaseRow,
	loadProceedings,
	lockCase,
	type ProceedingRow,
	requireCase,
	requireProceeding,
	toMovement,
	toProceedingDetail,
	toProceedingSummary,
} from "./case-store.ts";
import { onlyDigits, parseCnjNumber } from "./cnj.ts";

export interface ProceedingDetails {
	instance?: ProceedingRow["instance"];
	proceedingClass?: string | null;
	courtUnit?: string | null;
	sealed?: boolean;
}

/** Cada linha usa 9 parâmetros e o PostgreSQL aceita 65.535 por comando. */
const INSERT_BATCH = 1000;

export function createProceedingService(run: ModuleDb["run"]) {
	const api: Pick<
		CasesApi,
		"findProceedingByCnj" | "listMonitoredProceedings" | "appendMovements"
	> = {
		async findProceedingByCnj(ctx, cnj) {
			const [row] = await run(ctx, ({ tx }) =>
				loadProceedings(tx, ctx, eq(proceedings.cnjNumber, onlyDigits(cnj))),
			);
			return row ? toProceedingSummary(row) : null;
		},
		/** Inclui caso encerrado: só desligar o monitoramento para de consultar, para não perder publicação. */
		async listMonitoredProceedings(ctx) {
			const rows = await run(ctx, ({ tx }) =>
				loadProceedings(tx, ctx, eq(proceedings.monitored, true)),
			);
			return rows.map(toProceedingSummary);
		},
		async appendMovements(ctx, input) {
			assertNotAgent(ctx, "movement.append");
			return run(ctx, (uow) => appendMovements(ctx, uow, input));
		},
	};

	return {
		api,

		async register(
			ctx: RequestContext,
			caseId: string,
			data: ProceedingDetails & { cnjNumber: string },
		) {
			assertHuman(ctx, "proceeding.register");
			const { number, courtCode } = parseCnjNumber(data.cnjNumber);
			return run(ctx, async ({ tx, publish, audit }) => {
				const current = await lockCase(tx, caseId);
				if (current.status === "closed") {
					throw new AppError(
						"conflict",
						"Este caso está encerrado. Reabra o caso para cadastrar o processo.",
					);
				}
				const [row] = await tx
					.insert(proceedings)
					.values({
						...data,
						cnjNumber: number,
						courtCode,
						caseId,
						tenantId: ctx.tenantId,
					})
					.onConflictDoNothing()
					.returning();
				if (!row) {
					const [existing] = await tx
						.select({ caseId: proceedings.caseId })
						.from(proceedings)
						.where(eq(proceedings.cnjNumber, number));
					throw new AppError(
						"conflict",
						existing?.caseId === caseId
							? "Este processo já está neste caso."
							: "Este processo já está cadastrado em outro caso.",
						existing,
					);
				}
				await tx
					.update(cases)
					.set({
						// Processo distribuído: deixou de ser só uma consulta.
						status: current.status === "prospect" ? "active" : current.status,
						...(row.sealed ? sealedAgain(current) : {}),
					})
					.where(eq(cases.id, caseId));
				await publish(proceedingRegistered, {
					proceedingId: row.id,
					caseId,
					cnjNumber: number,
					courtCode,
				});
				await audit({
					action: "proceeding.registered",
					entityType: "proceeding",
					entityId: row.id,
					summary: `Processo do ${courtCode} cadastrado e monitoramento ligado.`,
				});
				return toProceedingDetail(row);
			});
		},

		async update(
			ctx: RequestContext,
			id: string,
			patch: ProceedingDetails & { monitored?: boolean },
		) {
			assertHuman(ctx, "proceeding.update");
			return run(ctx, async ({ tx, audit }) => {
				const { caseId } = await requireProceeding(tx, ctx, id);
				const parent = await lockCase(tx, caseId);
				// Lê de novo depois da trava: o valor de antes dela pode estar velho.
				const before = await requireProceeding(tx, ctx, id);
				const [row] = await tx
					.update(proceedings)
					.set(patch)
					.where(eq(proceedings.id, id))
					.returning();
				if (!row) throw notFound("Processo");
				if (row.sealed && !before.sealed) {
					await tx
						.update(cases)
						.set(sealedAgain(parent))
						.where(eq(cases.id, caseId));
				}
				const facts = [
					row.sealed !== before.sealed &&
						(row.sealed
							? "marcado como segredo de justiça"
							: "deixou de ser segredo de justiça"),
					row.monitored !== before.monitored &&
						(row.monitored
							? "monitoramento ligado"
							: "monitoramento desligado"),
				].filter((fact) => fact !== false);
				await audit({
					action: "proceeding.updated",
					entityType: "proceeding",
					entityId: id,
					summary: `Processo alterado${facts.length > 0 ? `: ${facts.join(", ")}` : ""}.`,
				});
				return toProceedingDetail(row);
			});
		},

		async listMovements(
			ctx: RequestContext,
			proceedingId: string,
			page: { page: number; pageSize: number },
		) {
			return run(ctx, async ({ tx }) => {
				await requireProceeding(tx, ctx, proceedingId);
				const where = eq(movements.proceedingId, proceedingId);
				const rows = await tx
					.select()
					.from(movements)
					.where(where)
					.orderBy(desc(movements.occurredAt), desc(movements.id))
					.limit(page.pageSize)
					.offset((page.page - 1) * page.pageSize);
				return {
					items: rows.map((row) => toMovement(ctx, row)),
					total: await tx.$count(movements, where),
					...page,
				};
			});
		},

		async listCaseMovements(
			ctx: RequestContext,
			caseId: string,
			limit: number,
		) {
			return run(ctx, async ({ tx }) => {
				await requireCase(tx, ctx, caseId);
				const rows = await tx
					.select({ movement: movements, cnjNumber: proceedings.cnjNumber })
					.from(movements)
					.innerJoin(proceedings, eq(proceedings.id, movements.proceedingId))
					.where(eq(proceedings.caseId, caseId))
					.orderBy(desc(movements.occurredAt), desc(movements.id))
					.limit(limit);
				return rows.map((row) => ({
					...toMovement(ctx, row.movement),
					cnjNumber: row.cnjNumber,
				}));
			});
		},

		/** Andamento que a pessoa viu fora do Rito e quer deixar no histórico. */
		async addManualMovement(
			ctx: RequestContext,
			proceedingId: string,
			data: Pick<Movement, "occurredAt" | "title" | "detail">,
		) {
			assertHuman(ctx, "movement.create");
			await run(ctx, async (uow) => {
				await appendMovements(ctx, uow, {
					proceedingId,
					source: "manual",
					movements: [{ ...data, externalId: randomUUID(), code: null }],
				});
				await uow.audit({
					action: "movement.created",
					entityType: "proceeding",
					entityId: proceedingId,
					summary: "Andamento incluído à mão.",
				});
			});
		},
	};
}

export type ProceedingService = ReturnType<typeof createProceedingService>;

/** Liberação dada antes não vale para um segredo novo: a pessoa precisa liberar de novo. */
function sealedAgain(current: CaseRow): Pick<CaseRow, "agentAccess"> {
	return {
		agentAccess: current.agentAccess === "blocked" ? "blocked" : "default",
	};
}

async function appendMovements(
	ctx: RequestContext,
	{ tx, publish }: UnitOfWork,
	input: Parameters<CasesApi["appendMovements"]>[1],
): Promise<{ added: number }> {
	// Uma gravação por processo de cada vez: dois lotes iguais em ordem diferente travariam um ao outro.
	const [proceeding] = await tx
		.select()
		.from(proceedings)
		.where(eq(proceedings.id, input.proceedingId))
		.for("no key update");
	if (!proceeding) throw notFound("Processo");

	const added: { title: string; occurredAt: Date }[] = [];
	for (let i = 0; i < input.movements.length; i += INSERT_BATCH) {
		const batch = input.movements.slice(i, i + INSERT_BATCH);
		const rows = await tx
			.insert(movements)
			.values(
				batch.map((item) => ({
					tenantId: ctx.tenantId,
					proceedingId: proceeding.id,
					source: input.source,
					externalId: item.externalId,
					occurredAt: new Date(item.occurredAt),
					code: item.code,
					title: storable(item.title),
					detail: item.detail && storable(item.detail),
				})),
			)
			.onConflictDoNothing()
			.returning({
				title: movements.title,
				occurredAt: movements.occurredAt,
			});
		added.push(...rows);
	}

	const [first, ...rest] = added;
	if (!first) return { added: 0 };
	const latest = rest.reduce(
		(newest, item) => (item.occurredAt > newest.occurredAt ? item : newest),
		first,
	);
	await publish(movementsAdded, {
		proceedingId: proceeding.id,
		caseId: proceeding.caseId,
		cnjNumber: proceeding.cnjNumber,
		source: input.source,
		count: added.length,
		latestTitle: latest.title,
		latestOn: today(latest.occurredAt),
	});
	return { added: added.length };
}

/** O PostgreSQL recusa o caractere nulo, e um texto assim faria perder o lote inteiro de andamentos. */
const storable = (text: string) => text.replaceAll("\0", "");
