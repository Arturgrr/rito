import { randomUUID } from "node:crypto";
import type { Actor, RequestContext } from "./context.ts";
import { createHttpApp } from "./http-app.ts";
import type { JobQueue, Logger, ModuleInstance } from "./module.ts";

export function testContext(
	overrides: { tenantId?: string; actor?: Actor } = {},
): RequestContext {
	return {
		tenantId: overrides.tenantId ?? randomUUID(),
		actor: overrides.actor ?? {
			kind: "user",
			userId: randomUUID(),
			role: "owner",
		},
		requestId: randomUUID(),
	};
}

/** O mesmo usuário e escritório, só que agindo por um agente de IA. */
export function asAgent(ctx: RequestContext): RequestContext {
	const userId = ctx.actor.kind === "system" ? randomUUID() : ctx.actor.userId;
	return {
		...ctx,
		actor: { kind: "agent", userId, role: "owner", clientId: "test-client" },
	};
}

export const silentLogger: Logger = {
	info() {},
	warn() {},
	error() {},
	debug() {},
};

export interface EnqueuedJob {
	tenantId: string;
	job: string;
	payload: Record<string, unknown>;
	singletonKey: string | undefined;
}

export function recordingJobQueue(): JobQueue & { jobs: EnqueuedJob[] } {
	const jobs: EnqueuedJob[] = [];
	return {
		jobs,
		async enqueue(ctx, job, payload = {}, options = {}) {
			jobs.push({
				tenantId: ctx.tenantId,
				job,
				payload,
				singletonKey: options.singletonKey,
			});
		},
	};
}

/** Sobe só as rotas de um módulo, já autenticado como `ctx`, para usar com `app.inject`. */
export async function createModuleTestApp(
	instance: ModuleInstance<unknown>,
	ctx: () => RequestContext | null,
) {
	const app = createHttpApp();
	app.addHook("onRequest", async (request) => {
		request.ritoContext = ctx();
	});
	if (instance.routes) await app.register(instance.routes);
	await app.ready();
	return app;
}
