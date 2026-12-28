import type { ModuleDb } from "@rito/db";
import { GetTenantUseCase } from "./getTenant-usecase.ts";
import { ListActiveTenantsUseCase } from "./listActiveTenants-usecase.ts";
import { ListMembersUseCase } from "./listMembers-usecase.ts";

/** O escritório e as pessoas dele. */
export function createMemberUseCases(deps: { db: ModuleDb }) {
	return {
		getTenant: new GetTenantUseCase(deps),
		listActiveTenants: new ListActiveTenantsUseCase(deps),
		listMembers: new ListMembersUseCase(deps),
	};
}

export type MemberUseCases = ReturnType<typeof createMemberUseCases>;
