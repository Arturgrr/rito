import type { FailedTask, SystemApi, TenantSummary } from "@rito/contracts";
import { drainOutbox, pruneOutbox } from "@rito/db";
import {
	type EventEnvelope,
	type JobDefinition,
	type JobQueue,
	type Logger,
	OFFICE_TIME_ZONE,
	type RequestContext,
	type Subscription,
	systemContext,
} from "@rito/module-kit";
import type { Pool } from "pg";
import { PgBoss } from "pg-boss";

export interface RuntimeModule {
	readonly name: string;
	readonly jobs?: readonly JobDefinition[];
	readonly subscriptions?: readonly Subscription[];
}

interface JobPayload {
	tenantId: string;
	payload: Record<string, unknown>;
}

/** Trabalho que falhou de vez fica guardado por 60 dias, para alguém ver e tentar de novo. */
const KEEP_FAILED_SECONDS = 60 * 24 * 60 * 60;
const KEEP_DONE_SECONDS = 7 * 24 * 60 * 60;
const OUTBOX_INTERVAL_MS = 1_000;
const PRUNE_INTERVAL_MS = 6 * 60 * 60 * 1000;

const jobQueueName = (module: string, job: string) => `job.${module}.${job}`;
const tickQueueName = (module: string, job: string) => `tick.${module}.${job}`;
const eventQueueName = (module: string, handler: string) =>
	`event.${module}.${handler}`;

/**
 * Filas em cima do próprio PostgreSQL: rotinas com horário, trabalhos avulsos e entrega de eventos.
 * Cada assinante tem sua fila, então a falha de um não segura os outros.
 */
export class JobRuntime implements SystemApi {
	readonly #boss: PgBoss;
	readonly #pool: Pool;
	readonly #logger: Logger;
	#modules: readonly RuntimeModule[] = [];
	#timers: NodeJS.Timeout[] = [];
	#draining: Promise<void> | null = null;
	#started = false;

	constructor(input: { databaseUrl: string; pool: Pool; logger: Logger }) {
		this.#pool = input.pool;
		this.#logger = input.logger;
		this.#boss = new PgBoss({
			connectionString: input.databaseUrl,
			schema: "pgboss",
			createSchema: false,
			max: 5,
		});
		this.#boss.on("error", (error) =>
			this.#logger.error({ err: error }, "job queue error"),
		);
	}

	/** A fila que um módulo recebe; ele só enxerga os próprios trabalhos. */
	queueFor(module: string): JobQueue {
		return {
			enqueue: async (ctx, job, payload = {}, options = {}) => {
				const data: JobPayload = { tenantId: ctx.tenantId, payload };
				await this.#boss.send(jobQueueName(module, job), data, {
					singletonKey: `${ctx.tenantId}:${options.singletonKey ?? crypto.randomUUID()}`,
					...(options.startAfterSeconds
						? { startAfter: options.startAfterSeconds }
						: {}),
				});
			},
		};
	}

	async start(
		modules: readonly RuntimeModule[],
		listTenants: () => Promise<TenantSummary[]>,
	): Promise<void> {
		this.#modules = modules;
		await this.#boss.start();
		for (const module of modules) {
			for (const job of module.jobs ?? []) {
				await this.#startJob(module.name, job, listTenants);
			}
			for (const subscription of module.subscriptions ?? []) {
				await this.#startSubscription(module.name, subscription);
			}
		}
		this.#started = true;
		this.#timers = [
			setInterval(() => void this.drain(), OUTBOX_INTERVAL_MS),
			setInterval(() => void this.#prune(), PRUNE_INTERVAL_MS),
		];
	}

	async stop(): Promise<void> {
		for (const timer of this.#timers) clearInterval(timer);
		await this.#draining;
		if (this.#started)
			await this.#boss.stop({ graceful: true, timeout: 20_000 });
	}

	/** Entrega já os eventos pendentes de todos os módulos. */
	drain(): Promise<void> {
		this.#draining ??= this.#drainAll().finally(() => {
			this.#draining = null;
		});
		return this.#draining;
	}

	async listFailedTasks(ctx: RequestContext): Promise<FailedTask[]> {
		const failed = await this.#failedJobs(ctx);
		return failed.map(({ id, name, completed_on }) => {
			const [, module = "", ...task] = name.split(".");
			return {
				id,
				module,
				task: task.join("."),
				failedAt: completed_on.toISOString(),
			};
		});
	}

	/** Coloca de novo na fila o que falhou neste escritório. Quem trata evento é idempotente. */
	async retryFailedTasks(ctx: RequestContext): Promise<number> {
		// Fila de um assinante que não existe mais: tentar de novo só esconderia a falha.
		const running = new Set(
			this.#modules.flatMap(({ name, jobs = [], subscriptions = [] }) => [
				...jobs.map((job) => jobQueueName(name, job.name)),
				...subscriptions.map(({ handler }) => eventQueueName(name, handler)),
			]),
		);
		let retried = 0;
		for (const { id, name } of await this.#failedJobs(ctx)) {
			if (!running.has(name)) continue;
			try {
				await this.#boss.retry(name, id);
				retried += 1;
			} catch (error) {
				// Uma que não volta não pode impedir as outras.
				this.#logger.error({ err: error, queue: name }, "retry refused");
			}
		}
		return retried;
	}

	/**
	 * O que esgotou as tentativas neste escritório. Evento perdido sempre conta; rotina com horário só conta
	 * enquanto não houver uma execução boa depois da falha.
	 */
	async #failedJobs(ctx: RequestContext) {
		const { rows } = await this.#pool.query<{
			id: string;
			name: string;
			completed_on: Date;
		}>(
			`select j.id, j.name, j.completed_on
			   from pgboss.job j
			  where j.state = 'failed'
			    and (j.name like 'event.%' or j.name like 'job.%')
			    and j.data->>'tenantId' = $1
			    and (j.name like 'event.%' or not exists (
			          select 1 from pgboss.job later
			           where later.name = j.name and later.state = 'completed'
			             and later.data->>'tenantId' = $1
			             and later.completed_on > j.completed_on))
			  order by j.completed_on limit 1000`,
			[ctx.tenantId],
		);
		return rows;
	}

	async #startJob(
		module: string,
		job: JobDefinition,
		listTenants: () => Promise<TenantSummary[]>,
	) {
		const name = jobQueueName(module, job.name);
		await this.#boss.createQueue(name, {
			// Um trabalho por chave na fila: horário atrasado não acumula cópias.
			policy: "short",
			retryLimit: job.retryLimit ?? 3,
			retryBackoff: true,
			expireInSeconds: job.timeoutSeconds ?? 900,
			deleteAfterSeconds: KEEP_DONE_SECONDS,
		});
		await this.#boss.work<JobPayload>(
			name,
			{ localConcurrency: job.concurrency ?? 1, burstWhenBatchFull: true },
			async ([item]) => {
				if (!item) return;
				const ctx = systemContext(item.data.tenantId, `${module}.${job.name}`);
				await this.#track(module, job.name, ctx, () =>
					job.run(ctx, item.data.payload),
				);
			},
		);
		if (!job.cron) return;
		const tick = tickQueueName(module, job.name);
		await this.#boss.createQueue(tick, { policy: "short", retryLimit: 2 });
		await this.#boss.work(tick, async () => {
			const queue = this.queueFor(module);
			for (const tenant of await listTenants()) {
				await queue.enqueue(
					systemContext(tenant.id, `${module}.${job.name}`),
					job.name,
					{},
					{ singletonKey: "cron" },
				);
			}
		});
		await this.#boss.schedule(tick, job.cron, null, { tz: OFFICE_TIME_ZONE });
	}

	async #startSubscription(module: string, subscription: Subscription) {
		const name = eventQueueName(module, subscription.handler);
		await this.#boss.createQueue(name, {
			retryLimit: 10,
			retryBackoff: true,
			retryDelay: 5,
			retryDelayMax: 3600,
			deleteAfterSeconds: KEEP_FAILED_SECONDS,
		});
		// Sem a rajada, a fila trata um evento a cada 2 s e a primeira leitura do DJEN leva horas.
		const options = { burstWhenBatchFull: true };
		await this.#boss.work<EventEnvelope>(name, options, async ([item]) => {
			if (!item) return;
			const event = item.data;
			const ctx: RequestContext = {
				...systemContext(event.tenantId, `${module}.${subscription.handler}`),
				requestId: event.id,
			};
			await this.#track(module, subscription.handler, ctx, () =>
				subscription.handle(ctx, event),
			);
		});
	}

	async #track(
		module: string,
		task: string,
		ctx: RequestContext,
		work: () => Promise<void>,
	) {
		const started = performance.now();
		const fields = { module, task, tenantId: ctx.tenantId };
		try {
			await work();
			this.#logger.info(
				{ ...fields, ms: Math.round(performance.now() - started) },
				"task done",
			);
		} catch (error) {
			this.#logger.error({ ...fields, err: error }, "task failed");
			throw error;
		}
	}

	async #drainAll() {
		for (const source of this.#modules) {
			try {
				let delivered = 0;
				do {
					delivered = await drainOutbox(this.#pool, source.name, (events) =>
						this.#fanOut(events),
					);
				} while (delivered > 0);
			} catch (error) {
				this.#logger.error(
					{ module: source.name, err: error },
					"outbox delivery failed",
				);
			}
		}
	}

	async #fanOut(events: EventEnvelope[]) {
		for (const event of events) {
			for (const module of this.#modules) {
				for (const subscription of module.subscriptions ?? []) {
					if (subscription.event.name !== event.name) continue;
					await this.#boss.send(
						eventQueueName(module.name, subscription.handler),
						event,
					);
				}
			}
		}
	}

	async #prune() {
		for (const module of this.#modules) {
			await pruneOutbox(this.#pool, module.name).catch((error) =>
				this.#logger.error({ module: module.name, err: error }, "prune failed"),
			);
		}
	}
}
