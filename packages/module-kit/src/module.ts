import type { FastifyBaseLogger } from "fastify";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { z } from "zod";
import type { RequestContext } from "./context.ts";
import type { EventDefinition, EventEnvelope } from "./events.ts";

export type Logger = Pick<
	FastifyBaseLogger,
	"info" | "warn" | "error" | "debug"
>;

/** Quem assina roda de novo se falhar: o tratamento precisa ser idempotente (use `db.runOnce`). */
export interface Subscription {
	readonly event: EventDefinition;
	/** Único dentro do módulo. Não renomeie depois de publicado: ele marca o que já foi processado. */
	readonly handler: string;
	handle(ctx: RequestContext, event: EventEnvelope): Promise<void>;
}

export function subscribe<Schema extends z.ZodType>(
	event: EventDefinition<Schema>,
	handler: string,
	handle: (
		ctx: RequestContext,
		event: EventEnvelope<z.output<Schema>>,
	) => Promise<void>,
): Subscription {
	return {
		event,
		handler,
		handle: (ctx, envelope) =>
			handle(ctx, {
				...envelope,
				payload: event.schema.parse(envelope.payload),
			}),
	};
}

export interface JobDefinition {
	/** Único dentro do módulo, em kebab-case. */
	readonly name: string;
	/** Horário no fuso America/Sao_Paulo. Sem cron, só roda por `jobs.enqueue`. */
	readonly cron?: string;
	/** Execuções ao mesmo tempo, somando todos os escritórios. Padrão 1. */
	readonly concurrency?: number;
	readonly retryLimit?: number;
	readonly timeoutSeconds?: number;
	/** Roda uma vez para cada escritório ativo. */
	run(ctx: RequestContext, payload: unknown): Promise<void>;
}

export interface JobQueue {
	/** `singletonKey` evita duplicar um trabalho que já está na fila. */
	enqueue(
		ctx: RequestContext,
		job: string,
		payload?: Record<string, unknown>,
		options?: { startAfterSeconds?: number; singletonKey?: string },
	): Promise<void>;
}

/**
 * Ferramenta oferecida ao agente de IA por MCP.
 *
 * `read` só consulta. `draft` só ACRESCENTA rascunho, nota ou proposta que uma pessoa precisa revisar.
 * Não existe um terceiro valor de propósito: ação crítica não vira ferramenta.
 */
export interface AgentTool {
	readonly name: string;
	readonly title: string;
	readonly description: string;
	readonly effect: "read" | "draft";
	readonly input: z.ZodObject;
	run(ctx: RequestContext, input: unknown): Promise<unknown>;
}

export function defineAgentTool<Input extends z.ZodObject>(tool: {
	name: string;
	title: string;
	description: string;
	effect: "read" | "draft";
	input: Input;
	run(ctx: RequestContext, input: z.output<Input>): Promise<unknown>;
}): AgentTool {
	return {
		...tool,
		run: (ctx, input) => tool.run(ctx, tool.input.parse(input)),
	};
}

export interface ModuleHealth {
	readonly status: "ok" | "degraded";
	readonly detail?: string;
}

/** O que um módulo entrega para o servidor montar. */
export interface ModuleInstance<Api> {
	/** Contrato público, definido em `@rito/contracts`. É a única porta para outros módulos. */
	readonly api: Api;
	/** Assunto → rotas, montadas em `/api/v1/<assunto>`. Exigem login com 2FA, salvo `config.access`. */
	readonly routes?: Readonly<Record<string, FastifyPluginAsyncZod>>;
	readonly jobs?: readonly JobDefinition[];
	readonly subscriptions?: readonly Subscription[];
	readonly agentTools?: readonly AgentTool[];
	health?(): Promise<ModuleHealth>;
}

export interface ModuleCreateInput<Db, Env, Deps> {
	readonly db: Db;
	readonly env: Env;
	readonly logger: Logger;
	readonly jobs: JobQueue;
	/** Contratos públicos de outros módulos, nunca a implementação. */
	readonly deps: Deps;
}

/** Regras de banco do módulo, aplicadas pela migração (ver `@rito/db/migrate`). */
export interface ModuleDatabase {
	/** Nome do módulo e também do schema no PostgreSQL. */
	readonly name: string;
	/**
	 * Tabelas onde um agente de IA pode INSERIR, com a condição SQL que a linha dele precisa cumprir (por
	 * exemplo `status = 'proposed'`). Alterar e apagar são sempre negados a agentes.
	 */
	readonly agentInsertable?: Readonly<Record<string, string>>;
	/**
	 * Tipo de registro → assunto que a trilha de auditoria mostra para a pessoa. Sem isso vale o nome do módulo.
	 */
	readonly auditSubjects?: Readonly<Record<string, string>>;
	/** Tabelas sem `tenant_id`. Exceção rara: hoje só `identity` usa. */
	readonly globalTables?: readonly string[];
}

export interface ModuleDefinition<
	Db,
	EnvSchema extends z.ZodObject,
	Deps,
	Api,
> {
	readonly database: ModuleDatabase;
	readonly env: EnvSchema;
	create(
		input: ModuleCreateInput<Db, z.output<EnvSchema>, Deps>,
	): ModuleInstance<Api>;
}
