import type { AuditApi } from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import {
	auditEntryRecorded,
	type ModuleDefinition,
	subscribe,
} from "@rito/module-kit";
import { z } from "zod";
import { createAuditService } from "./core/audit-service.ts";
import { auditRoutes } from "./http/routes.ts";

export type AuditDeps = Record<never, never>;

export const auditModule = {
	database: { name: "audit" },
	env: z.object({}),
	create({ db }) {
		const service = createAuditService({ db });
		return {
			api: {},
			routes: auditRoutes(service),
			subscriptions: [
				subscribe(auditEntryRecorded, "store-entry", service.record),
			],
		};
	},
} satisfies ModuleDefinition<ModuleDb, z.ZodObject, AuditDeps, AuditApi>;
