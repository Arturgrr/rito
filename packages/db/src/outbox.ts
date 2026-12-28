import type { Actor, EventEnvelope } from "@rito/module-kit";
import type { Pool } from "pg";
import { DISPATCHER_ROLE, moduleRole } from "./roles.ts";

interface OutboxRow {
	id: string;
	tenant_id: string;
	name: string;
	payload: unknown;
	actor: Actor;
	occurred_at: Date;
}

/**
 * Entrega um lote da caixa de saída de um módulo. O evento só é marcado como entregue se `deliver`
 * der certo para o lote inteiro, então a entrega é "pelo menos uma vez" e quem recebe usa `runOnce`.
 */
export async function drainOutbox(
	pool: Pool,
	module: string,
	deliver: (events: EventEnvelope[]) => Promise<void>,
	batchSize = 100,
): Promise<number> {
	moduleRole(module);
	const client = await pool.connect();
	try {
		await client.query("begin");
		await client.query(`set local role ${DISPATCHER_ROLE}`);
		const { rows } = await client.query<OutboxRow>(
			`select id, tenant_id, name, payload, actor, occurred_at
			   from "${module}".outbox
			  where dispatched_at is null
			  order by id limit $1 for update skip locked`,
			[batchSize],
		);
		if (rows.length > 0) {
			await deliver(
				rows.map((row) => ({
					id: row.id,
					tenantId: row.tenant_id,
					name: row.name,
					payload: row.payload,
					actor: row.actor,
					occurredAt: row.occurred_at.toISOString(),
				})),
			);
			await client.query(
				`update "${module}".outbox set dispatched_at = now() where id = any($1)`,
				[rows.map((row) => row.id)],
			);
		}
		await client.query("commit");
		return rows.length;
	} catch (error) {
		await client.query("rollback").catch(() => {});
		throw error;
	} finally {
		client.release();
	}
}

/** Apaga eventos entregues há mais de `days` dias. */
export async function pruneOutbox(pool: Pool, module: string, days = 30) {
	moduleRole(module);
	const client = await pool.connect();
	try {
		await client.query("begin");
		await client.query(`set local role ${DISPATCHER_ROLE}`);
		await client.query(
			`delete from "${module}".outbox where dispatched_at < now() - make_interval(days => $1)`,
			[days],
		);
		await client.query("commit");
	} catch (error) {
		await client.query("rollback").catch(() => {});
		throw error;
	} finally {
		client.release();
	}
}
