import { oabRegistrationAdded, proceedingRegistered } from "@rito/contracts";
import { type Subscription, subscribe } from "@rito/module-kit";
import type { CourtUseCases } from "../usecases/court-sync/index.ts";

const LINK_AND_SYNC = "link-and-sync-proceeding";

export const courtSubscriptions = (useCases: CourtUseCases): Subscription[] => [
	subscribe(oabRegistrationAdded, "sync-new-oab", (ctx) =>
		useCases.scheduleSyncSoon.execute(ctx),
	),
	subscribe(proceedingRegistered, LINK_AND_SYNC, (ctx, event) =>
		useCases.syncRegisteredProceeding.execute(ctx, event, LINK_AND_SYNC),
	),
];
