import type { IncomingHttpHeaders } from "node:http";
import { type Auth, createAuth } from "@rito/auth";
import type { IdentityApi } from "@rito/contracts";
import { createPool, type ModuleDb, moduleRole } from "@rito/db";
import type { Mailer } from "@rito/mailer";
import type { ModuleDatabase, ModuleInstance } from "@rito/module-kit";
import { drizzle } from "drizzle-orm/node-postgres";
import { z } from "zod";
import * as schema from "./database/schema/index.ts";
import { eventSubscriptions } from "./events/subscriptions.ts";
import { auditRoutes } from "./http/routes/audit.ts";
import { identityRoutes } from "./http/routes/identity.ts";
import type { GetAgentContextUseCase } from "./usecases/access/getAgentContext-usecase.ts";
import type { RecoverAccessUseCase } from "./usecases/access/recoverAccess-usecase.ts";
import type { ResolvedSession } from "./usecases/access/resolveSession-usecase.ts";
import { createPublicApi, createUseCases } from "./usecases/index.ts";

export const identityEnv = z.object({
	BETTER_AUTH_SECRET: z.string().min(32, "use pelo menos 32 caracteres"),
	/** Se preenchido, o primeiro cadastro também pede este código. Sem ele, quem chegar primeiro cria a conta. */
	SETUP_TOKEN: z.string().min(16).optional(),
});

export const identityDatabase: ModuleDatabase = {
	name: "identity",
	globalTables: [
		"user",
		"session",
		"account",
		"verification",
		"two_factor",
		"password_attempts",
		"organization",
		"member",
		"invitation",
		"jwks",
		"oauth_client",
		"oauth_resource",
		"oauth_client_resource",
		"oauth_refresh_token",
		"oauth_access_token",
		"oauth_consent",
		"oauth_client_assertion",
	],
};

export type { ResolvedSession };

export type SessionResolver = (
	headers: IncomingHttpHeaders,
) => Promise<ResolvedSession | null>;

export interface IdentityInstance extends ModuleInstance<IdentityApi> {
	readonly auth: Auth;
	readonly resolveSession: SessionResolver;
	readonly agentContext: GetAgentContextUseCase["execute"];
	readonly recoverAccess: RecoverAccessUseCase["execute"];
	close(): Promise<void>;
}

/** Diferente dos outros módulos, também entrega ao servidor o login e a identificação de quem chama. */
export function createIdentity(input: {
	db: ModuleDb;
	databaseUrl: string;
	env: z.output<typeof identityEnv>;
	publicUrl: string;
	mailer: Mailer;
}): IdentityInstance {
	// O Better Auth fala direto com o banco, preso ao papel do módulo.
	const pool = createPool(input.databaseUrl, {
		max: 5,
		role: moduleRole("identity"),
	});
	const auth: Auth = createAuth({
		publicUrl: input.publicUrl,
		secret: input.env.BETTER_AUTH_SECRET,
		database: drizzle({ client: pool }),
		schema,
		onCredentialsHardened: ({ userId, sessions }) =>
			useCases.access.revokeAccess.execute(userId, { sessions }),
		onAgentConsented: ({ userId }) =>
			useCases.access.dropStaleAgentTokens.execute(userId),
		passwordLimit: {
			allow: (address) =>
				useCases.access.limitPasswordAttempts.execute(address),
			clear: (address) =>
				useCases.access.clearPasswordAttempts.execute(address),
		},
		sendPasswordReset: ({ email, name, url }) =>
			input.mailer.send({
				to: email,
				subject: "Redefinir sua senha do Rito",
				text: `Olá, ${name}.\n\nPara criar uma nova senha, abra o link abaixo. Ele vale por 30 minutos.\n\n${url}\n\nSe você não pediu isso, ignore este e-mail.`,
			}),
	});

	const useCases = createUseCases({
		db: input.db,
		auth,
		setupToken: input.env.SETUP_TOKEN,
		hashPassword: async (password) =>
			(await auth.$context).password.hash(password),
		emailConfigured: input.mailer.configured,
	});
	const { access, audit } = useCases;

	return {
		api: createPublicApi(useCases),
		routes: {
			identity: identityRoutes(useCases),
			audit: auditRoutes(audit),
		},
		subscriptions: eventSubscriptions(audit.recordAuditEntry),
		auth,
		resolveSession: (headers) => access.resolveSession.execute(headers),
		agentContext: (request) => access.getAgentContext.execute(request),
		recoverAccess: (email, newPassword) =>
			access.recoverAccess.execute(email, newPassword),
		close: () => pool.end(),
	};
}
