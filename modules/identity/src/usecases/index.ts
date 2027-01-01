import type { Auth } from "@rito/auth";
import type { IdentityApi } from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import { createAccessUseCases } from "./access/index.ts";
import { createAgentConnectionUseCases } from "./agent-connections/index.ts";
import { createAuditUseCases } from "./audit/index.ts";
import { createMemberUseCases } from "./members/index.ts";
import { createOabRegistrationUseCases } from "./oab-registrations/index.ts";
import { createOnboardingUseCases } from "./onboarding/index.ts";
import { createSetupUseCases } from "./setup/index.ts";

export function createUseCases(input: {
	db: ModuleDb;
	auth: Auth;
	setupToken: string | undefined;
	hashPassword: (password: string) => Promise<string>;
	emailConfigured: boolean;
}) {
	const { db } = input;
	return {
		access: createAccessUseCases(input),
		agentConnections: createAgentConnectionUseCases({ db }),
		audit: createAuditUseCases({ db }),
		members: createMemberUseCases({ db }),
		oabRegistrations: createOabRegistrationUseCases({ db }),
		onboarding: createOnboardingUseCases({ db }),
		setup: createSetupUseCases(input),
	};
}

export type IdentityUseCases = ReturnType<typeof createUseCases>;

/** O que os outros módulos podem pedir a este. */
export const createPublicApi = ({
	members,
	oabRegistrations,
}: IdentityUseCases): IdentityApi => ({
	listActiveTenants: () => members.listActiveTenants.execute(),
	getTenant: (ctx) => members.getTenant.execute(ctx),
	listMembers: (ctx) => members.listMembers.execute(ctx),
	listOabRegistrations: (ctx) =>
		oabRegistrations.listOabRegistrations.execute(ctx),
});
