import { idColumn, tenantIdColumn, timestamps } from "@rito/db";
import { text, unique, uuid } from "drizzle-orm/pg-core";
import { identitySchema } from "./auth.ts";

/** Só o que o Rito não consegue conferir sozinho; OAB, caso e agente conectado ele vê nos próprios dados. */
export const onboardingSteps = [
	"first_check",
	"deadline_rules",
	"alerts",
	"guide_hidden",
] as const;

export const onboardingProgress = identitySchema.table(
	"onboarding_progress",
	{
		id: idColumn(),
		tenantId: tenantIdColumn(),
		userId: uuid("user_id").notNull(),
		step: text("step", { enum: onboardingSteps }).notNull(),
		...timestamps(),
	},
	(table) => [
		unique("onboarding_progress_tenant_user_step_uq").on(
			table.tenantId,
			table.userId,
			table.step,
		),
	],
);
