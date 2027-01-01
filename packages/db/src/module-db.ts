import {
	type AuditInput,
	auditEntryRecorded,
	type EventDefinition,
	type ModuleDatabase,
	type RequestContext,
} from "@rito/module-kit";
import { DrizzleQueryError, sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { pgSchema } from "drizzle-orm/pg-core";
import type { Pool } from "pg";
import type { z } from "zod";
import { messagingTables } from "./columns.ts";
import { moduleRole } from "./roles.ts";

export type Transaction = Parameters<
	Parameters<NodePgDatabase["transaction"]>[0]
>[0];

/** Uma transação já presa ao escritório e ao autor da ação. */
export interface UnitOfWork {
	readonly tx: Transaction;
	/** Grava o evento na mesma transação: se ela falhar, o evento não sai. */
	publish<Schema extends z.ZodType>(
		event: EventDefinition<Schema>,
		payload: z.input<Schema>,
	): Promise<void>;
	audit(entry: AuditInput): Promise<void>;
}

export interface ModuleDb {
	/**
	 * Único jeito de falar com o banco. Abre a transação com o papel do módulo e o escritório do
	 * contexto, então linhas de outro escritório e tabelas de outro módulo não existem para o SQL.
	 */
	run<T>(
		ctx: RequestContext,
		work: (uow: UnitOfWork) => Promise<T>,
	): Promise<T>;
	/** Como `run`, mas ignora evento que este `handler` já tratou. Devolve `false` se ignorou. */
	runOnce(
		ctx: RequestContext,
		event: { id: string },
		handler: string,
		work: (uow: UnitOfWork) => Promise<void>,
	): Promise<boolean>;
}

/** Consulta recusada pelo PostgreSQL. Traz só código e restrição, nunca os valores gravados. */
export class DatabaseError extends Error {
	override name = "DatabaseError";
	readonly code: string | undefined;
	readonly constraint: string | undefined;

	constructor(cause: unknown) {
		const code = textOf(cause, "code");
		const constraint = textOf(cause, "constraint");
		super(
			`Consulta recusada pelo banco (${code ?? "sem código"}, ${constraint ?? "sem restrição"}).`,
		);
		this.code = code;
		this.constraint = constraint;
	}
}

function textOf(cause: unknown, key: string): string | undefined {
	if (typeof cause !== "object" || cause === null) return undefined;
	const value: unknown = Reflect.get(cause, key);
	return typeof value === "string" ? value : undefined;
}

/** O erro do Drizzle leva CPF, endereço e teor de documento na mensagem, e ela vai para o log. */
async function withoutValues<T>(work: () => Promise<T>): Promise<T> {
	try {
		return await work();
	} catch (error) {
		if (error instanceof DrizzleQueryError)
			throw new DatabaseError(error.cause);
		throw error;
	}
}

export function createModuleDb(
	pool: Pool,
	{ name: module, agentInsertable, auditSubjects }: ModuleDatabase,
): ModuleDb {
	const agentsOnlyRead = Object.keys(agentInsertable ?? {}).length === 0;
	const db = drizzle({ client: pool });
	const role = moduleRole(module);
	const { outbox, inbox } = messagingTables(pgSchema(module));

	const run: ModuleDb["run"] = (ctx, work) =>
		withoutValues(() =>
			db.transaction(async (tx) => {
				await tx.execute(sql`select
				set_config('role', ${role}, true),
				set_config('app.tenant_id', ${ctx.tenantId}, true),
				set_config('app.actor_kind', ${ctx.actor.kind}, true)`);
				// Vale também para tabela sem RLS, como as de login.
				if (ctx.actor.kind === "agent" && agentsOnlyRead) {
					await tx.execute(sql`set transaction read only`);
				}
				const publish: UnitOfWork["publish"] = async (event, payload) => {
					await tx.insert(outbox).values({
						tenantId: ctx.tenantId,
						name: event.name,
						payload: event.schema.parse(payload),
						actor: ctx.actor,
					});
				};
				return work({
					tx,
					publish,
					audit: (entry) =>
						publish(auditEntryRecorded, {
							module: auditSubjects?.[entry.entityType] ?? module,
							requestId: ctx.requestId,
							...entry,
						}),
				});
			}),
		);

	return {
		run,
		async runOnce(ctx, event, handler, work) {
			return run(ctx, async (uow) => {
				const claimed = await uow.tx
					.insert(inbox)
					.values({ tenantId: ctx.tenantId, eventId: event.id, handler })
					.onConflictDoNothing()
					.returning({ eventId: inbox.eventId });
				if (claimed.length === 0) return false;
				await work(uow);
				return true;
			});
		},
	};
}
