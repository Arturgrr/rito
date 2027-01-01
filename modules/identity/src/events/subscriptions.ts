import {
	auditEntryRecorded,
	type Subscription,
	subscribe,
} from "@rito/module-kit";
import type { RecordAuditEntryUseCase } from "../usecases/audit/recordAuditEntry-usecase.ts";

export const eventSubscriptions = (
	recordAuditEntry: RecordAuditEntryUseCase,
): readonly Subscription[] => [
	subscribe(auditEntryRecorded, recordAuditEntry.handler, (ctx, event) =>
		recordAuditEntry.execute(ctx, event),
	),
];
