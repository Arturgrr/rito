import type { IncomingHttpHeaders } from "node:http";
import { type Auth, createAuth, fromNodeHeaders } from "@rito/auth";
import type { IdentityApi } from "@rito/contracts";
import { createPool, type ModuleDb, moduleRole } from "@rito/db";
import type { Mailer } from "@rito/mailer";
import {
	auditEntryRecorded,
	type ModuleDatabase,
	type ModuleInstance,
	subscribe,
} from "@rito/module-kit";
import { drizzle } from "drizzle-orm/node-postgres";
import { z } from "zod";
import { createAuditService } from "./audit/core/audit-service.ts";
import { auditRoutes } from "./audit/http/routes.ts";
import {
	createIdentityService,
	type IdentityService,
	type Membership,
} from "./core/identity-service.ts";
import * as schema from "./database/schema/index.ts";
import { identityRoutes } from "./http/routes.ts";

export const identityEnv = z.object({
	BETTER_AUTH_SECRET: z.string().min(32, "use pelo menos 32 caracteres"),
	/** Necessário só para a configuração inicial. */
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

export interface ResolvedSession {
	user: { id: string; name: string; email: string };
	twoFactorEnabled: boolean;
	membership: Membership | null;
}

export type SessionResolver = (
	headers: IncomingHttpHeaders,
) => Promise<ResolvedSession | null>;

export interface IdentityInstance extends ModuleInstance<IdentityApi> {
	readonly auth: Auth;
	readonly resolveSession: SessionResolver;
	readonly agentContext: IdentityService["agentContext"];
	readonly recoverAccess: IdentityService["recoverAccess"];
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
	const auth = createAuth({
		publicUrl: input.publicUrl,
		secret: input.env.BETTER_AUTH_SECRET,
		database: drizzle({ client: pool }),
		schema,
		onCredentialsHardened: ({ userId, sessions }) =>
			service.revokeAccess(userId, { sessions }),
		onAgentConsented: ({ userId }) => service.dropStaleAgentTokens(userId),
		sendPasswordReset: ({ email, name, url }) =>
			input.mailer.send({
				to: email,
				subject: "Redefinir sua senha do Rito",
				text: `Olá, ${name}.\n\nPara criar uma nova senha, abra o link abaixo. Ele vale por 30 minutos.\n\n${url}\n\nSe você não pediu isso, ignore este e-mail.`,
			}),
	});

	const service = createIdentityService({
		db: input.db,
		setupToken: input.env.SETUP_TOKEN,
		hashPassword: async (password) =>
			(await auth.$context).password.hash(password),
	});

	const audit = createAuditService({ db: input.db });

	const resolveSession: SessionResolver = async (headers) => {
		const found = await auth.api.getSession({
			headers: fromNodeHeaders(headers),
		});
		if (!found) return null;
		const twoFactorEnabled = found.user.twoFactorEnabled === true;
		if (twoFactorEnabled && !found.session.twoFactorVerified) return null;
		return {
			user: {
				id: found.user.id,
				name: found.user.name,
				email: found.user.email,
			},
			twoFactorEnabled,
			membership: await service.membershipOf(
				found.user.id,
				found.session.activeOrganizationId,
			),
		};
	};

	return {
		api: service.api,
		routes: {
			identity: identityRoutes(
				service,
				resolveSession,
				input.mailer.configured,
			),
			audit: auditRoutes(audit),
		},
		subscriptions: [subscribe(auditEntryRecorded, "store-entry", audit.record)],
		auth,
		resolveSession,
		agentContext: service.agentContext,
		recoverAccess: service.recoverAccess,
		close: () => pool.end(),
	};
}
