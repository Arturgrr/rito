import { randomUUID } from "node:crypto";
import {
	type CasesApi,
	type Movement,
	movementsAdded,
	proceedingRegistered,
} from "@rito/contracts";
import type { ModuleDb, Transaction, UnitOfWork } from "@rito/db";
import {
	AppError,
	assertHuman,
	assertNotAgent,
	notFound,
	type RequestContext,
	today,
} from "@rito/module-kit";
import { desc, eq } from "drizzle-orm";
import { cases, movements, proceedings } from "../database/schema/index.ts";
import {
	type CaseRow,
	loadProceedings,
	lockCase,
	lockProceeding,
	type ProceedingRow,
	requireCase,
	requireProceeding,
	toMovement,
	toProceedingDetail,
	toProceedingSummary,
} from "./case-store.ts";
import { onlyDigits, parseCnjNumber } from "./cnj.ts";
import { caseLabel, formatCnj } from "./text.ts";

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
		| "findProceedingByCnj"
		| "listMonitoredProceedings"
		| "markProceedingSealed"
		| "appendMovements"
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
		/** Já em segredo, não faz nada: a consulta diária não pode desfazer a liberação dada por uma pessoa. */
		async markProceedingSealed(ctx, proceedingId) {
			assertNotAgent(ctx, "proceeding.seal");
			await run(ctx, async ({ tx, audit }) => {
				const current = await lockProceeding(tx, proceedingId);
				if (current.sealed) return;
				await tx
					.update(proceedings)
					.set({ sealed: true })
					.where(eq(proceedings.id, proceedingId));
				await cancelRelease(tx, await lockCase(tx, current.caseId));
				await audit({
					action: "proceeding.sealed",
					entityType: "proceeding",
					entityId: proceedingId,
					summary: `Processo ${formatCnj(current.cnjNumber)} marcado como segredo de justiça por indicação do tribunal.`,
				});
			});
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
				const parent = await lockCase(tx, caseId);
				assertAcceptsProceeding(parent);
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
				await receiveProceeding(tx, parent, row);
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
					summary: `Processo ${formatCnj(number)} (${courtCode}) cadastrado no caso ${caseLabel(parent.title)}, com monitoramento ligado.`,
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
				const before = await lockProceeding(tx, id);
				const [row] = await tx
					.update(proceedings)
					.set(patch)
					.where(eq(proceedings.id, id))
					.returning();
				if (!row) throw notFound("Processo");
				if (row.sealed && !before.sealed) {
					await cancelRelease(tx, await lockCase(tx, row.caseId));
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
					summary: `Processo ${formatCnj(row.cnjNumber)} alterado${facts.length > 0 ? `: ${facts.join(", ")}` : ""}.`,
				});
				return toProceedingDetail(row);
			});
		},

		/** Conserta processo cadastrado no caso errado. Os andamentos vão junto; as anotações ficam. */
		async move(ctx: RequestContext, id: string, caseId: string) {
			assertHuman(ctx, "proceeding.move");
			return run(ctx, async ({ tx, publish, audit }) => {
				const before = await lockProceeding(tx, id);
				if (before.caseId === caseId) {
					throw new AppError("conflict", "Este processo já está neste caso.");
				}
				// Sempre na mesma ordem, para duas mudanças cruzadas não travarem uma à outra.
				const locked = new Map<string, CaseRow>();
				for (const each of [before.caseId, caseId].sort()) {
					locked.set(each, await lockCase(tx, each));
				}
				const from = locked.get(before.caseId);
				const to = locked.get(caseId);
				if (!from || !to) throw notFound("Caso");
				assertAcceptsProceeding(to);
				const [row] = await tx
					.update(proceedings)
					.set({ caseId })
					.where(eq(proceedings.id, id))
					.returning();
				if (!row) throw notFound("Processo");
				await receiveProceeding(tx, to, row);
				await keepHiddenWithout(tx, from, row);
				await publish(proceedingRegistered, {
					proceedingId: id,
					caseId,
					cnjNumber: row.cnjNumber,
					courtCode: row.courtCode,
				});
				await audit({
					action: "proceeding.moved",
					entityType: "proceeding",
					entityId: id,
					summary: `Processo ${formatCnj(row.cnjNumber)} movido do caso ${caseLabel(from.title)} para o caso ${caseLabel(to.title)}.`,
				});
				return toProceedingDetail(row);
			});
		},

		/** Só para cadastro errado: com andamento gravado, o histórico não pode sumir. */
		async remove(ctx: RequestContext, id: string) {
			assertHuman(ctx, "proceeding.delete");
			await run(ctx, async ({ tx, audit }) => {
				const row = await lockProceeding(tx, id, "update");
				if ((await tx.$count(movements, eq(movements.proceedingId, id))) > 0) {
					throw new AppError(
						"conflict",
						"Este processo já tem andamentos e não pode ser removido. Desligue o monitoramento ou mova para o caso certo.",
					);
				}
				await tx.delete(proceedings).where(eq(proceedings.id, id));
				const parent = await lockCase(tx, row.caseId);
				await keepHiddenWithout(tx, parent, row);
				await audit({
					action: "proceeding.deleted",
					entityType: "proceeding",
					entityId: id,
					summary: `Processo ${formatCnj(row.cnjNumber)} removido do caso ${caseLabel(parent.title)}: cadastro errado, sem andamentos.`,
				});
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
				const { cnjNumber } = await lockProceeding(uow.tx, proceedingId);
				await appendMovements(ctx, uow, {
					proceedingId,
					source: "manual",
					movements: [{ ...data, externalId: randomUUID(), code: null }],
				});
				await uow.audit({
					action: "movement.created",
					entityType: "proceeding",
					entityId: proceedingId,
					summary: `Andamento incluído à mão no processo ${formatCnj(cnjNumber)}.`,
				});
			});
		},
	};
}

export type ProceedingService = ReturnType<typeof createProceedingService>;

function assertAcceptsProceeding(parent: CaseRow) {
	if (parent.status !== "closed") return;
	throw new AppError(
		"conflict",
		"Este caso está encerrado. Reabra o caso para incluir o processo.",
	);
}

async function receiveProceeding(
	tx: Transaction,
	parent: CaseRow,
	proceeding: ProceedingRow,
) {
	if (parent.status === "prospect") {
		// Processo distribuído: deixou de ser só uma consulta.
		await tx
			.update(cases)
			.set({ status: "active" })
			.where(eq(cases.id, parent.id));
	}
	if (proceeding.sealed) await cancelRelease(tx, parent);
}

/** Liberação dada antes não vale para um segredo novo: a pessoa precisa liberar de novo. */
async function cancelRelease(tx: Transaction, parent: CaseRow) {
	if (parent.agentAccess !== "released") return;
	await tx
		.update(cases)
		.set({ agentAccess: "default" })
		.where(eq(cases.id, parent.id));
}

/**
 * O caso que perdeu um processo em segredo continua escondido: as anotações dele podem falar do segredo.
 * Para mostrar aos agentes, a pessoa libera.
 */
async function keepHiddenWithout(
	tx: Transaction,
	parent: CaseRow,
	proceeding: ProceedingRow,
) {
	if (!proceeding.sealed || parent.agentAccess !== "default") return;
	await tx
		.update(cases)
		.set({ agentAccess: "blocked" })
		.where(eq(cases.id, parent.id));
}

async function appendMovements(
	ctx: RequestContext,
	{ tx, publish }: UnitOfWork,
	input: Parameters<CasesApi["appendMovements"]>[1],
): Promise<{ added: number }> {
	// Uma gravação por processo de cada vez: dois lotes iguais em ordem diferente travariam um ao outro.
	const proceeding = await lockProceeding(tx, input.proceedingId);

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
