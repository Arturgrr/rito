import type { IdentityInstance } from "@rito/identity";
import { AppError, type RouteAccess } from "@rito/module-kit";
import type { FastifyInstance } from "fastify";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * Porta de entrada da API. O padrão é o mais fechado (`member`), então rota nova que esquecer de
 * declarar acesso nasce protegida. Só aceita sessão em cookie: token de agente de IA não entra aqui.
 */
export function installAccessControl(
	app: FastifyInstance,
	identity: Pick<IdentityInstance, "resolveSession">,
	publicUrl: string,
) {
	app.addHook("onRequest", async (request) => {
		const access: RouteAccess = request.routeOptions.config.access ?? "member";
		if (!SAFE_METHODS.has(request.method)) {
			// Navegadores sempre mandam Origin em escrita. Outro site não pode agir pela pessoa.
			const origin = request.headers.origin;
			if (origin !== publicUrl) {
				throw new AppError("forbidden", "Origem não permitida.");
			}
		}
		if (access === "public") return;

		const session = await identity.resolveSession(request.headers);
		if (!session) {
			throw new AppError(
				"unauthenticated",
				"Entre na sua conta para continuar.",
			);
		}
		if (access === "session") return;
		if (!session.twoFactorEnabled) {
			throw new AppError(
				"two_factor_required",
				"Ative a verificação em duas etapas para continuar.",
			);
		}
		if (!session.membership) {
			throw new AppError("forbidden", "Sua conta não está em um escritório.");
		}
		request.ritoContext = {
			tenantId: session.membership.tenantId,
			requestId: request.id,
			actor: {
				kind: "user",
				userId: session.user.id,
				role: session.membership.role,
			},
		};
	});
}
