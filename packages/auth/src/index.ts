import { cimd } from "@better-auth/cimd";
import { fetchClientMetadataResource } from "@better-auth/cimd/node";
import { drizzleAdapter } from "@better-auth/drizzle-adapter/relations-v2";
import { mcp } from "@better-auth/mcp";
import { betterAuth } from "better-auth";
import {
	APIError,
	createAuthMiddleware,
	getSessionFromCtx,
} from "better-auth/api";
import { jwt, organization, twoFactor } from "better-auth/plugins";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";

/** Escopos que um agente de IA pode pedir. Não existe escopo para ação crítica. */
export const AGENT_SCOPES = ["rito:read", "rito:draft"] as const;

export const AUTH_BASE_PATH = "/api/auth";

export interface AuthOptions {
	/** Endereço público do Rito, sem barra no fim. Tela, API e MCP ficam no mesmo domínio. */
	publicUrl: string;
	secret: string;
	database: NodePgDatabase;
	/** Tabelas do schema `identity`. */
	schema: Record<string, unknown>;
	sendPasswordReset(input: {
		email: string;
		name: string;
		url: string;
	}): Promise<void>;
	/**
	 * 2FA ligado, senha trocada ou redefinida. Quem entrou antes, com a proteção antiga, tem que perder o
	 * acesso: `sessions` diz se as sessões também caem (o Better Auth já cuida delas na troca de senha).
	 */
	onCredentialsHardened(input: {
		userId: string;
		sessions: boolean;
	}): Promise<void>;
}

export function mcpResource(publicUrl: string): string {
	return `${publicUrl}/mcp`;
}

export function createAuth(options: AuthOptions) {
	const secure = options.publicUrl.startsWith("https://");
	return betterAuth({
		appName: "Rito",
		baseURL: options.publicUrl,
		basePath: AUTH_BASE_PATH,
		secret: options.secret,
		trustedOrigins: [options.publicUrl],
		telemetry: { enabled: false },
		database: drizzleAdapter(options.database, {
			provider: "pg",
			schema: options.schema,
		}),
		// `/token` devolveria um JWT de sessão assinado com a mesma chave dos tokens de agente.
		disabledPaths: ["/token", "/sign-up/email"],
		emailAndPassword: {
			enabled: true,
			// Contas nascem só da configuração inicial, feita pelo módulo identity.
			disableSignUp: true,
			minPasswordLength: 12,
			maxPasswordLength: 200,
			revokeSessionsOnPasswordReset: true,
			resetPasswordTokenExpiresIn: 30 * 60,
			onPasswordReset: ({ user }) =>
				options.onCredentialsHardened({ userId: user.id, sessions: false }),
			sendResetPassword: ({ user, url }) =>
				options.sendPasswordReset({ email: user.email, name: user.name, url }),
		},
		session: {
			expiresIn: 7 * 24 * 60 * 60,
			updateAge: 24 * 60 * 60,
			// Sem cache em cookie: sair ou revogar vale na hora.
			cookieCache: { enabled: false },
		},
		databaseHooks: {
			user: {
				update: {
					// Roda antes de o Better Auth trocar a sessão atual por uma nova, já com 2FA.
					before: async (change, context) => {
						const userId = context?.context.session?.user.id;
						if (change.twoFactorEnabled === true && userId) {
							await options.onCredentialsHardened({ userId, sessions: true });
						}
					},
				},
			},
		},
		hooks: {
			before: createAuthMiddleware(async (ctx) => {
				if (ctx.path !== "/oauth2/consent") return;
				const session = await getSessionFromCtx(ctx);
				const user: Record<string, unknown> | undefined = session?.user;
				if (user?.twoFactorEnabled !== true) {
					throw new APIError("FORBIDDEN", {
						message:
							"Ative a verificação em duas etapas antes de conectar um agente.",
					});
				}
			}),
			after: createAuthMiddleware(async (ctx) => {
				const userId = ctx.context.session?.user.id;
				const failed = ctx.context.returned instanceof APIError;
				if (ctx.path === "/change-password" && userId && !failed) {
					await options.onCredentialsHardened({ userId, sessions: false });
				}
			}),
		},
		rateLimit: {
			enabled: true,
			window: 60,
			max: 100,
			customRules: {
				"/sign-in/email": { window: 60, max: 5 },
				"/two-factor/*": { window: 60, max: 5 },
				"/request-password-reset": { window: 300, max: 3 },
			},
		},
		advanced: {
			useSecureCookies: secure,
			defaultCookieAttributes: { sameSite: "lax", httpOnly: true, secure },
			database: { generateId: "uuid" },
		},
		plugins: [
			twoFactor({ issuer: "Rito" }),
			organization({ allowUserToCreateOrganization: false }),
			jwt({ disableSettingJwtHeader: true }),
			mcp({
				loginPage: "/entrar",
				consentPage: "/conectar-agente",
				resource: mcpResource(options.publicUrl),
				scopes: ["openid", "profile", "offline_access", ...AGENT_SCOPES],
				accessTokenExpiresIn: 15 * 60,
			}),
			cimd({
				fetchClientMetadataResource,
				metadataProfile: "mcp-2026-07-28",
			}),
		],
	});
}

export type Auth = ReturnType<typeof createAuth>;
export { fromNodeHeaders } from "better-auth/node";
