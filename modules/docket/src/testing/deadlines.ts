import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import type { CaseSummary, CasesApi, DeadlinesApi } from "@rito/contracts";
import { createTestDatabase, type TestDatabase } from "@rito/db/testing";
import {
	type Actor,
	type AgentTool,
	notFound,
	type RequestContext,
	type Subscription,
	systemContext,
} from "@rito/module-kit";
import {
	createModuleTestApp,
	recordingJobQueue,
	silentLogger,
	testContext,
} from "@rito/module-kit/testing";
import { afterAll, beforeAll, beforeEach } from "vitest";
import { deadlineSubscriptions } from "../events/deadline-subscriptions.ts";
import { deadlinesRoutes } from "../http/routes/deadlines.ts";
import { docketModule } from "../index.ts";
import { recheckCasesJob } from "../jobs/recheck-cases-job.ts";
import { deadlineTools } from "../mcp/deadline-tools.ts";
import {
	type ClosureUseCases,
	createClosureUseCases,
} from "../usecases/closures/index.ts";
import {
	createDeadlinesApi,
	createDeadlineUseCases,
	type DeadlineUseCases,
} from "../usecases/deadlines/index.ts";
import {
	createTaskUseCases,
	type TaskUseCases,
} from "../usecases/tasks/index.ts";

/** `cases` de mentira: o caso em `sealedIds` some para o agente, como manda o contrato. */
export const known = new Map<string, CaseSummary>();
export const sealedIds = new Set<string>();
export const fakeCases: {
	down: boolean;
	/** Algo que acontece em `cases` logo depois da próxima consulta. */
	afterLookup: (() => void) | null;
} = { down: false, afterLookup: null };
const unused = () => Promise.reject(new Error("não usado pelos prazos"));
const cases: CasesApi = {
	async getByIds(ctx, ids) {
		if (fakeCases.down) throw new Error("cases fora do ar");
		return ids.flatMap((id) =>
			ctx.actor.kind === "agent" && sealedIds.has(id)
				? []
				: (known.get(id) ?? []),
		);
	},
	async require(ctx, id) {
		const [found] = await cases.getByIds(ctx, [id]);
		if (!found) throw notFound("Caso");
		return found;
	},
	async findProceedingByCnj(_ctx, cnj) {
		if (fakeCases.down) throw new Error("cases fora do ar");
		const found = [...known.values()]
			.flatMap((item) => item.proceedings)
			.find((entry) => entry.cnjNumber === cnj);
		const meanwhile = fakeCases.afterLookup;
		fakeCases.afterLookup = null;
		meanwhile?.();
		return found ?? null;
	},
	search: unused,
	listByClient: unused,
	listMonitoredProceedings: unused,
	appendMovements: unused,
	markProceedingSealed: unused,
};

export function addCase(
	options: {
		sealed?: boolean;
		cnjNumber?: string;
		area?: CaseSummary["area"];
	} = {},
) {
	const id = randomUUID();
	const sealed = options.sealed ?? false;
	known.set(id, {
		id,
		title: "Caso de teste",
		area: options.area ?? "civil",
		status: "active",
		clientIds: [],
		proceedings: options.cnjNumber
			? [
					{
						id: randomUUID(),
						caseId: id,
						cnjNumber: options.cnjNumber,
						courtCode: "TJMG",
						sealed,
						monitored: true,
					},
				]
			: [],
	});
	if (sealed) sealedIds.add(id);
	return id;
}
export const jobs = recordingJobQueue();
export let database: TestDatabase;
export let deadlines: DeadlineUseCases;
export let tasks: TaskUseCases;
export let closures: ClosureUseCases;
/** O que o módulo de prazos entrega ao servidor e aos outros módulos. */
export let api: DeadlinesApi;
export let agentTools: AgentTool[];
export let app: Awaited<ReturnType<typeof createModuleTestApp>>;
/** Um escritório novo a cada teste. */
export let ctx: RequestContext;
let subscriptions: Subscription[];

/** Chame uma vez no começo do arquivo de teste. */
export function setupDeadlines(): void {
	beforeAll(async () => {
		database = await createTestDatabase([
			{
				database: docketModule.database,
				migrationsFolder: fileURLToPath(
					new URL("../../migrations", import.meta.url),
				),
			},
		]);
		const db = database.forModule("docket");
		const deps = { db, cases, logger: silentLogger, jobs };
		deadlines = createDeadlineUseCases(deps);
		tasks = createTaskUseCases(deps);
		closures = createClosureUseCases(deps);
		api = createDeadlinesApi(deadlines);
		agentTools = deadlineTools({ deadlines, tasks });
		subscriptions = deadlineSubscriptions(deadlines);
		app = await createModuleTestApp(
			deadlinesRoutes({ deadlines, tasks, closures }),
			() => ctx,
		);
	});
	afterAll(async () => {
		await app?.close();
		await database?.close();
	});
	beforeEach(() => {
		ctx = testContext();
		fakeCases.down = false;
		fakeCases.afterLookup = null;
	});
}

export const PAGE = { page: 1, pageSize: 50 };
export const calculation = {
	courtCode: "TJMG",
	availableOn: "2027-03-01",
	days: 15,
	counting: "business_days" as const,
	doubled: false,
};
export const manual = {
	title: "Contestação",
	notes: null,
	caseId: null,
	dueOn: "2030-05-10",
};

export function noticePayload(overrides: Record<string, unknown> = {}) {
	return {
		noticeId: randomUUID(),
		courtCode: "TJMG",
		cnjNumber: null,
		proceedingId: null,
		caseId: null,
		availableOn: "2027-03-01",
		publishedOn: "2027-03-02",
		kind: "Intimação",
		court: "1ª Vara Cível",
		text: "Apresentar contestação no prazo de 15 (quinze) dias úteis.",
		secret: false,
		republicationOf: null,
		...overrides,
	};
}

export async function deliver(
	handler:
		| "propose-deadlines"
		| "link-proceeding"
		| "apply-notice-change"
		| "follow-notice-link"
		| "follow-notice-handled",
	payload: Record<string, unknown>,
	id: string = randomUUID(),
	occurredAt = new Date().toISOString(),
	actor: Actor = systemContext(ctx.tenantId, handler).actor,
) {
	const subscription = subscriptions.find((item) => item.handler === handler);
	if (!subscription) throw new Error(`assinatura ${handler} não existe`);
	const system = systemContext(ctx.tenantId, handler);
	await subscription.handle(system, {
		id,
		name: subscription.event.name,
		tenantId: ctx.tenantId,
		occurredAt,
		actor,
		payload,
	});
}

export async function recheckCases() {
	const job = recheckCasesJob(deadlines.syncDeadlineCases);
	await job.run(systemContext(ctx.tenantId, job.name), {});
}

export async function received(overrides: Record<string, unknown> = {}) {
	const payload = noticePayload(overrides);
	await deliver("propose-deadlines", payload);
	const { items } = await deadlines.listDeadlines.execute(ctx, {}, PAGE);
	const created = items.filter((item) => item.noticeId === payload.noticeId);
	const [first] = created;
	if (!first) throw new Error("nenhuma proposta criada");
	return { payload, created, first };
}

export function tool(name: string) {
	const found = agentTools.find((item) => item.name === name);
	if (!found) throw new Error(`ferramenta ${name} não existe`);
	return found;
}

export async function ownEvents() {
	const events = await database.pendingEvents("docket");
	return events.filter(
		(event) =>
			event.tenantId === ctx.tenantId && event.name.startsWith("deadlines."),
	);
}
export const eventNames = async () =>
	(await ownEvents()).map((event) => event.name);

/** O tribunal mexe na publicação. Sem outros dados, só o tipo da mudança é novo. */
export async function noticeChange(
	payload: Record<string, unknown>,
	change: "rectified" | "cancelled" | "reactivated",
	overrides: Record<string, unknown> = {},
	options: { id?: string; occurredAt?: string } = {},
) {
	await deliver(
		"apply-notice-change",
		{ reason: null, ...payload, ...overrides, change },
		options.id,
		options.occurredAt,
	);
	return (await deadlines.listDeadlines.execute(ctx, {}, PAGE)).items;
}
