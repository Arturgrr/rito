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
import { installAccessControl } from "./http/access.ts";
import { isAuthPathAllowed } from "./http/auth-paths.ts";
import { systemRoutes } from "./http/system-routes.ts";
import {
	keepRawBody,
	sendWebResponse,
	toWebRequest,
} from "./http/web-request.ts";
import { createAgentEndpoint } from "./mcp/server.ts";
import type { MountedModule } from "./modules.ts";
import type { JobRuntime } from "./runtime/jobs.ts";

export interface AppInput {
	publicUrl: string;
	identity: IdentityInstance;
	modules: readonly MountedModule[];
	jobs: Pick<JobRuntime, "listFailedTasks" | "retryFailedTasks">;
	/** IPs ou redes dos proxies à frente do Rito. Só deles se aceita X-Forwarded-For. */
	trustedProxies?: readonly string[];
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
		// Rede interna: proxy do Coolify e o app web. Com Cloudflare na frente, os IPs dela entram por env.
		trustProxy: [
			"loopback",
			"linklocal",
			"uniquelocal",
			...(input.trustedProxies ?? []),
		],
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
			tags: input.modules
				.flatMap(({ routes }) => Object.keys(routes ?? {}))
				.map((name) => ({ name })),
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
			handler: async (request, reply) => {
				if (!isAuthPathAllowed(request.url)) {
					throw new AppError("not_found", "Endereço não encontrado.");
				}
				return toAuth(request, reply);
			},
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
			for (const [subject, routes] of Object.entries(module.routes ?? {})) {
				await scope.register(
					async (child) => {
						child.addHook("onRoute", (route) => {
							route.schema = { tags: [subject], ...route.schema };
						});
						await child.register(routes);
					},
					{ prefix: `/api/v1/${subject}` },
				);
			}
		}
		await scope.register(
			async (child) => {
				child.addHook("onRoute", (route) => {
					route.schema = { tags: ["system"], ...route.schema };
				});
				await child.register(systemRoutes(input.modules, input.jobs));
			},
			{ prefix: "/api/v1/system" },
		);
	});

	await app.ready();
	return app;
}
