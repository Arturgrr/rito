import type { Auth } from "@rito/auth";
import type { ModuleDb } from "@rito/db";
import { DropStaleAgentTokensUseCase } from "./dropStaleAgentTokens-usecase.ts";
import { GetAgentContextUseCase } from "./getAgentContext-usecase.ts";
import { GetMeUseCase } from "./getMe-usecase.ts";
import { GetMembershipUseCase } from "./getMembership-usecase.ts";
import { RecoverAccessUseCase } from "./recoverAccess-usecase.ts";
import { ResolveSessionUseCase } from "./resolveSession-usecase.ts";
import { RevokeAccessUseCase } from "./revokeAccess-usecase.ts";

/** Quem entra no Rito, com que papel, e o que derruba esse acesso. */
export function createAccessUseCases(input: {
	db: ModuleDb;
	auth: Auth;
	hashPassword: (password: string) => Promise<string>;
	emailConfigured: boolean;
}) {
	const { db, auth, hashPassword, emailConfigured } = input;
	const getMembership = new GetMembershipUseCase({ db });
	const resolveSession = new ResolveSessionUseCase({ auth, getMembership });
	return {
		dropStaleAgentTokens: new DropStaleAgentTokensUseCase({ db }),
		getAgentContext: new GetAgentContextUseCase({ db, getMembership }),
		getMe: new GetMeUseCase({ resolveSession, emailConfigured }),
		recoverAccess: new RecoverAccessUseCase({ db, hashPassword }),
		resolveSession,
		revokeAccess: new RevokeAccessUseCase({ db }),
	};
}

export type AccessUseCases = ReturnType<typeof createAccessUseCases>;
