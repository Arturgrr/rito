import fastifyHelmet from "@fastify/helmet";
import fastifyRateLimit from "@fastify/rate-limit";
import fastifySwagger from "@fastify/swagger";
import type { IdentityInstance } from "@rito/identity";
import { AppError, createHttpApp } from "@rito/module-kit";
import scalar from "@scalar/fastify-api-reference";
import type { FastifyServerOptions } from "fastify";
import {
	jsonSchemaTransform,
	jsonSchemaTransformObject,
} from "fastify-type-provider-zod";
import { z } from "zod";
import { installAccessControl } from "./http/access.ts";
import {
	keepRawBody,
	sendWebResponse,
	toWebRequest,
} from "./http/web-request.ts";
import { createAgentEndpoint } from "./mcp/server.ts";
import type { MountedModule } from "./modules.ts";

export interface AppInput {
	publicUrl: string;
	identity: IdentityInstance;
	modules: readonly MountedModule[];
	/** Erros viram 503 em `/health/ready`. */
	checkReady: () => Promise<void>;
	logger?: FastifyServerOptions["logger"];
}

export const loggerOptions = (level: string) => ({
	level,
	redact: ["req.headers.authorization", "req.headers.cookie"],
	serializers: {
		// Sem a parte depois do "?": ela pode ter nome de cliente ou número de processo.
		req: (request: { method: string; url: string }) => ({
			method: request.method,
			path: request.url.split("?")[0],
		}),
	},
});

export async function buildApp(input: AppInput) {
	const app = createHttpApp({
		logger: input.logger ?? false,
		// Só confia em X-Forwarded-For vindo da rede interna (proxy do Coolify e o app web).
		trustProxy: "loopback, linklocal, uniquelocal",
		bodyLimit: 1024 * 1024,
		genReqId: () => crypto.randomUUID(),
		return503OnClosing: true,
	});

	await app.register(fastifyHelmet, { contentSecurityPolicy: false });
	await app.register(fastifyRateLimit, {
		max: 600,
		timeWindow: "1 minute",
		// Quem desconecta antes da hora fica sem IP, e o padrão do plugin quebra.
		keyGenerator: (request) => request.ip ?? "disconnected",
	});
	await app.register(fastifySwagger, {
		openapi: {
			openapi: "3.1.0",
			info: {
				title: "Rito API",
				version: "1.0.0",
				description:
					"API do Rito. Usa a sessão do navegador. Agentes de IA entram por `/mcp`, com permissões próprias.",
			},
			servers: [{ url: "/api/v1" }],
			tags: input.modules.map(({ name }) => ({ name })),
		},
		stripBasePath: true,
		transform: jsonSchemaTransform,
		transformObject: jsonSchemaTransformObject,
	});

	app.get("/health/live", { schema: { hide: true } }, async () => ({
		status: "ok",
	}));
	app.get("/health/ready", { schema: { hide: true } }, async (request) => {
		try {
			await input.checkReady();
			return { status: "ok" };
		} catch (error) {
			request.log.error({ err: error }, "not ready");
			throw new AppError("external_unavailable", "Serviço indisponível.");
		}
	});

	await app.register(async (scope) => {
		keepRawBody(scope as never);
		const toAuth = async (
			request: Parameters<typeof toWebRequest>[0],
			reply: Parameters<typeof sendWebResponse>[0],
		) =>
			sendWebResponse(
				reply,
				await input.identity.auth.handler(
					toWebRequest(request, input.publicUrl),
				),
			);
		scope.route({
			method: ["GET", "POST"],
			url: "/api/auth/*",
			schema: { hide: true },
			handler: toAuth,
		});
		scope.get("/.well-known/*", { schema: { hide: true } }, toAuth);

		const agent = createAgentEndpoint({
			identity: input.identity,
			tools: input.modules.flatMap((module) => module.agentTools ?? []),
			publicUrl: input.publicUrl,
			logger: app.log,
		});
		scope.route({
			method: ["GET", "POST", "DELETE"],
			url: "/mcp",
			schema: { hide: true },
			config: { rateLimit: { max: 120, timeWindow: "1 minute" } },
			handler: async (request, reply) =>
				sendWebResponse(
					reply,
					await agent(toWebRequest(request, input.publicUrl)),
				),
		});
	});

	await app.register(async (scope) => {
		installAccessControl(scope as never, input.identity, input.publicUrl);
		// O padrão "member" vale também para quem lê a documentação.
		await scope.register(scalar, {
			routePrefix: "/api/docs",
			configuration: {
				title: "Rito API",
				content: () => app.swagger(),
				telemetry: false,
			},
		});
		for (const module of input.modules) {
			if (!module.routes) continue;
			await scope.register(
				async (child) => {
					child.addHook("onRoute", (route) => {
						route.schema = { tags: [module.name], ...route.schema };
					});
					if (module.routes) await child.register(module.routes);
				},
				{ prefix: `/api/v1/${module.name}` },
			);
		}
		scope.get(
			"/api/v1/health",
			{
				schema: {
					operationId: "getModulesHealth",
					summary: "Situação de cada módulo",
					tags: ["health"],
					response: {
						200: z.array(
							z.object({
								module: z.string(),
								status: z.enum(["ok", "degraded"]),
								detail: z.string().optional(),
							}),
						),
					},
				},
			},
			() =>
				Promise.all(
					input.modules.map(async (module) => {
						try {
							const health = await module.health?.();
							return { module: module.name, status: "ok" as const, ...health };
						} catch {
							return { module: module.name, status: "degraded" as const };
						}
					}),
				),
		);
	});

	await app.ready();
	return app;
}
