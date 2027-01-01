import { fileURLToPath } from "node:url";
import type { Movement } from "@rito/contracts";
import { createTestDatabase } from "@rito/db/testing";
import type { RequestContext } from "@rito/module-kit";
import { recordingJobQueue, silentLogger } from "@rito/module-kit/testing";
import { casesModule } from "../index.ts";
import { createPublicApi, createUseCases } from "../usecases/index.ts";

export const CNJ = "0000832-35.2018.4.01.3202";
export const OTHER_CNJ = "1234567-79.2024.8.13.0001";
export const CNJ_DIGITS = "00008323520184013202";

export type CasesTestBed = Awaited<ReturnType<typeof createCasesTestBed>>;

/** Módulo inteiro num banco de teste, com atalhos para montar cliente, caso e processo. */
export async function createCasesTestBed() {
	const database = await createTestDatabase([
		{
			database: casesModule.database,
			migrationsFolder: fileURLToPath(
				new URL("../../migrations", import.meta.url),
			),
		},
	]);
	const db = database.forModule("cases");
	const useCases = createUseCases({ db, logger: silentLogger });
	const module = casesModule.create({
		db,
		deps: {},
		env: {},
		jobs: recordingJobQueue(),
		logger: silentLogger,
	});

	const openCase = (ctx: RequestContext, title = "Revisão de benefício") =>
		useCases.cases.createCase.execute(ctx, { title, area: "social_security" });

	return {
		db,
		useCases,
		api: createPublicApi(useCases).cases,
		routes: module.routes.cases,
		agentTools: module.agentTools,
		openCase,

		async addClient(ctx: RequestContext, name: string, archived = false) {
			const { id } = await useCases.clients.createClient.execute(ctx, {
				kind: "person",
				name,
			});
			if (archived) await useCases.clients.archiveClient.execute(ctx, id);
			return id;
		},

		async caseWithProceeding(ctx: RequestContext, sealed = false) {
			const { id } = await openCase(ctx);
			const proceeding = await useCases.proceedings.registerProceeding.execute(
				ctx,
				id,
				{ cnjNumber: CNJ, sealed },
			);
			return { caseId: id, proceedingId: proceeding.id };
		},

		eventsOf: async (ctx: RequestContext, name?: string) =>
			(await database.pendingEvents("cases")).filter(
				(event) =>
					event.tenantId === ctx.tenantId && (!name || event.name === name),
			),

		close: () => database.close(),
	};
}

export const movementNumber = (n: number): Movement => ({
	externalId: `mov-${n}`,
	occurredAt: new Date(Date.UTC(2026, 0, 1 + n, 12)).toISOString(),
	code: 60,
	title: `Andamento ${n}`,
	detail: null,
});
