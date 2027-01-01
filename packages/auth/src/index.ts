import { cimd } from "@better-auth/cimd";
import { fetchClientMetadataResource } from "@better-auth/cimd/node";
import { getIP } from "@better-auth/core/utils/ip";
import { drizzleAdapter } from "@better-auth/drizzle-adapter/relations-v2";
import { mcp } from "@better-auth/mcp";
import { type BetterAuthOptions, betterAuth } from "better-auth";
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
	/** Limite de senhas erradas por endereço de internet. */
	passwordLimit: {
		/** Conta a tentativa. `false`: endereço bloqueado. */
		allow(address: string): Promise<boolean>;
		clear(address: string): Promise<void>;
	};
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
	/** A pessoa autorizou um agente. O que sobrou de uma autorização anterior não pode voltar a valer. */
	onAgentConsented(input: { userId: string }): Promise<void>;
}

/** Sessão aberta só com a senha não faz nada disto depois que a conta tem 2FA. */
const NEEDS_VERIFIED_SESSION = new Set([
	"/change-password",
	"/list-sessions",
	"/revoke-session",
	"/revoke-other-sessions",
	"/two-factor/enable",
	"/two-factor/generate-backup-codes",
	"/oauth2/authorize",
	"/oauth2/consent",
	"/oauth2/continue",
]);

/** Rotas que conferem uma senha. Todas contam, senão uma serviria para adivinhar a senha da outra. */
const CHECKS_PASSWORD = new Set([
	"/sign-in/email",
	"/change-password",
	"/two-factor/enable",
	"/two-factor/generate-backup-codes",
]);

/** O servidor já trocou o cabeçalho pelo IP conferido. Rede IPv6 inteira conta como um endereço só. */
function addressOf(ctx: {
	headers?: Headers | undefined;
	context: { options: BetterAuthOptions };
}): string {
	return (
		(ctx.headers && getIP(ctx.headers, ctx.context.options)) ?? "desconhecido"
	);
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
			additionalFields: {
				/** Passou pela segunda etapa. Só isto abre os dados: ver `hooks.after`. */
				twoFactorVerified: {
					type: "boolean",
					required: true,
					defaultValue: false,
					input: false,
				},
			},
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
				if (CHECKS_PASSWORD.has(ctx.path)) {
					const allowed = await options.passwordLimit.allow(addressOf(ctx));
					if (!allowed) {
						throw new APIError("TOO_MANY_REQUESTS", {
							code: "TOO_MANY_WRONG_PASSWORDS",
							message:
								"Muitas senhas erradas. Espere 15 minutos e tente de novo.",
						});
					}
				}
				if (!NEEDS_VERIFIED_SESSION.has(ctx.path)) return;
				const found = await getSessionFromCtx(ctx);
				if (!found) return;
				const user: Record<string, unknown> = found.user;
				const session: Record<string, unknown> = found.session;
				if (user.twoFactorEnabled === true && !session.twoFactorVerified) {
					throw new APIError("UNAUTHORIZED", {
						message: "Entre de novo, com a verificação em duas etapas.",
					});
				}
				if (ctx.path === "/oauth2/consent" && user.twoFactorEnabled !== true) {
					throw new APIError("FORBIDDEN", {
						message:
							"Ative a verificação em duas etapas antes de conectar um agente.",
					});
				}
			}),
			after: createAuthMiddleware(async (ctx) => {
				const { returned } = ctx.context;
				if (returned instanceof APIError) return;
				// Só senha certa zera a conta. Pedido malfeito também conta, ou serviria para recomeçar.
				if (CHECKS_PASSWORD.has(ctx.path)) {
					await options.passwordLimit.clear(addressOf(ctx));
				}
				const current: Record<string, unknown> | undefined =
					ctx.context.session?.session;
				const created = ctx.context.newSession;
				if (created) {
					const user: Record<string, unknown> = created.user;
					// Na entrada vale o usuário lido junto com a senha: se ele já tinha 2FA, o Better Auth, logo depois
					// daqui, só mantém a sessão num aparelho de confiança. Quem entrou enquanto o 2FA era ligado fica
					// sem a marca, e a sessão não abre nada.
					const passed = ctx.path.startsWith("/two-factor/verify-")
						? true
						: ctx.path === "/sign-in/email"
							? user.twoFactorEnabled === true
							: current?.twoFactorVerified === true;
					if (passed) {
						await ctx.context.internalAdapter.updateSession(
							created.session.token,
							{ twoFactorVerified: true },
						);
					}
				}
				const userId = ctx.context.session?.user.id;
				if (!userId) return;
				if (ctx.path === "/change-password") {
					await options.onCredentialsHardened({ userId, sessions: false });
				}
				if (ctx.path === "/oauth2/consent") {
					await options.onAgentConsented({ userId });
				}
			}),
		},
		rateLimit: {
			enabled: true,
			window: 60,
			max: 100,
			customRules: {
				// Quem barra senha errada é `passwordLimit`; aqui é só contra enxurrada.
				"/sign-in/email": { window: 60, max: 20 },
				"/change-password": { window: 60, max: 20 },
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
			twoFactor({
				issuer: "Rito",
				accountLockout: { maxFailedAttempts: 5, durationSeconds: 15 * 60 },
			}),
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
