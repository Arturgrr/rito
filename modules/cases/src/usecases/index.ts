import type { CasesApi, ClientsApi } from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import type { Logger } from "@rito/module-kit";
import { createCaseUseCases } from "./cases/index.ts";
import { createClientUseCases } from "./clients/index.ts";
import { createMovementUseCases } from "./movements/index.ts";
import { createNoteUseCases } from "./notes/index.ts";
import { createProceedingUseCases } from "./proceedings/index.ts";

export function createUseCases({
	db,
	logger,
}: {
	db: ModuleDb;
	logger: Logger;
}) {
	const clients = createClientUseCases({ db });
	const notes = createNoteUseCases({ db });
	return {
		clients,
		notes,
		cases: createCaseUseCases({ db, logger, clients, notes }),
		proceedings: createProceedingUseCases({ db }),
		movements: createMovementUseCases({ db }),
	};
}

export type CasesModuleUseCases = ReturnType<typeof createUseCases>;

/** O que os outros módulos podem pedir a este. */
export function createPublicApi({
	clients,
	cases,
	proceedings,
	movements,
}: CasesModuleUseCases): { cases: CasesApi; clients: ClientsApi } {
	return {
		clients: {
			getByIds: (ctx, ids) => clients.getClientSummaries.execute(ctx, ids),
			require: (ctx, id) => clients.getClientSummary.execute(ctx, id),
			getQualification: (ctx, id) =>
				clients.getClientQualification.execute(ctx, id),
			search: (ctx, query, limit) =>
				clients.searchClients.execute(ctx, query, limit),
		},
		cases: {
			getByIds: (ctx, ids) => cases.getCaseSummaries.execute(ctx, ids),
			require: (ctx, id) => cases.getCaseSummary.execute(ctx, id),
			search: (ctx, query, limit) =>
				cases.searchCases.execute(ctx, query, limit),
			listByClient: (ctx, clientId) =>
				cases.listCasesByClient.execute(ctx, clientId),
			findProceedingByCnj: (ctx, cnj) =>
				proceedings.findProceedingByCnj.execute(ctx, cnj),
			listMonitoredProceedings: (ctx) =>
				proceedings.listMonitoredProceedings.execute(ctx),
			markProceedingSealed: (ctx, proceedingId) =>
				proceedings.markProceedingSealed.execute(ctx, proceedingId),
			appendMovements: (ctx, input) =>
				movements.appendMovements.execute(ctx, input),
		},
	};
}
