import {
	assertHuman,
	assertRole,
	ctxOf,
	errorResponses,
} from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { MountedModule } from "../modules.ts";
import type { JobRuntime } from "../runtime/jobs.ts";

/** Situação do próprio Rito: módulos e trabalhos internos que não terminaram. */
export function systemRoutes(
	modules: readonly MountedModule[],
	jobs: Pick<JobRuntime, "listFailedTasks" | "retryFailedTasks">,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.get(
			"/health",
			{
				schema: {
					operationId: "getModulesHealth",
					summary: "Situação de cada módulo",
					response: {
						200: z.array(
							z.object({
								module: z.string(),
								status: z.enum(["ok", "degraded"]),
								detail: z.string().optional(),
							}),
						),
						...errorResponses,
					},
				},
			},
			() =>
				Promise.all(
					modules.map(async (module) => {
						try {
							const health = await module.health?.();
							return { module: module.name, status: "ok" as const, ...health };
						} catch {
							return { module: module.name, status: "degraded" as const };
						}
					}),
				),
		);

		app.get(
			"/failed-tasks",
			{
				schema: {
					operationId: "listFailedTasks",
					summary: "Trabalhos internos que esgotaram as tentativas",
					response: {
						200: z.array(
							z.object({
								id: z.string(),
								module: z.string(),
								task: z.string(),
								failedAt: z.string(),
							}),
						),
						...errorResponses,
					},
				},
			},
			(request) => jobs.listFailedTasks(ctxOf(request)),
		);

		app.post(
			"/failed-tasks/retry",
			{
				schema: {
					operationId: "retryFailedTasks",
					summary: "Tenta de novo os trabalhos internos que falharam",
					response: {
						200: z.object({ retried: z.number().int() }),
						...errorResponses,
					},
				},
			},
			async (request) => {
				const ctx = ctxOf(request);
				assertHuman(ctx, "failed_task.retry");
				assertRole(ctx, ["owner", "admin"]);
				return { retried: await jobs.retryFailedTasks(ctx) };
			},
		);
	};
}
