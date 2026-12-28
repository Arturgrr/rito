import type { ModuleDb } from "@rito/db";
import { ListAuditEntriesUseCase } from "./listAuditEntries-usecase.ts";
import { RecordAuditEntryUseCase } from "./recordAuditEntry-usecase.ts";

export function createAuditUseCases(deps: { db: ModuleDb }) {
	return {
		listAuditEntries: new ListAuditEntriesUseCase(deps),
		recordAuditEntry: new RecordAuditEntryUseCase(deps),
	};
}

export type AuditUseCases = ReturnType<typeof createAuditUseCases>;
