import {
	type AuditInput,
	auditEntryRecorded,
	type EventDefinition,
	type RequestContext,
} from "@rito/module-kit";
import { sql } from "drizzle-orm";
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

export function createModuleDb(pool: Pool, module: string): ModuleDb {
	const db = drizzle({ client: pool });
	const role = moduleRole(module);
	const { outbox, inbox } = messagingTables(pgSchema(module));

	const run: ModuleDb["run"] = (ctx, work) =>
		db.transaction(async (tx) => {
			await tx.execute(sql`select
				set_config('role', ${role}, true),
				set_config('app.tenant_id', ${ctx.tenantId}, true),
				set_config('app.actor_kind', ${ctx.actor.kind}, true)`);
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
						module,
						requestId: ctx.requestId,
						...entry,
					}),
			});
		});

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
