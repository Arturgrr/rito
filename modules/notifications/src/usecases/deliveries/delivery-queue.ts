import type { ModuleDb } from "@rito/db";
import type { RequestContext } from "@rito/module-kit";
import {
	type DeliveryRecord,
	DeliveryRepository,
} from "../../repositories/delivery-repository.ts";
import {
	type NotificationRecord,
	NotificationRepository,
} from "../../repositories/notification-repository.ts";
import type { Outcome } from "./outcome.ts";

const MINUTE = 60_000;
/** Espera antes de cada nova tentativa. Depois da última, fica como falha para a pessoa ver. */
const RETRY_AFTER_MS = [1, 5, 15, 60, 180, 360, 720].map((n) => n * MINUTE);
/** Envio sem resposta há mais que isto é de um processo que caiu no meio. */
const ABANDONED_AFTER_MS = 10 * MINUTE;
const BATCH_SIZE = 500;

export interface QueueItem {
	delivery: DeliveryRecord;
	notification: NotificationRecord | null;
}

/** Reserva o que está na hora. Dois processos ao mesmo tempo nunca pegam o mesmo envio. */
export async function claimDueDeliveries(
	db: ModuleDb,
	ctx: RequestContext,
	at: Date,
): Promise<QueueItem[]> {
	return db.run(ctx, async ({ tx }) => {
		const deliveries = new DeliveryRepository(tx);
		const due = await deliveries.lockDue({
			at,
			abandonedAt: new Date(at.getTime() - ABANDONED_AFTER_MS),
			limit: BATCH_SIZE,
		});
		const expired = due.filter((row) => row.expiresAt && row.expiresAt <= at);
		if (expired.length > 0) {
			// Falha que passou da hora continua visível como falha; o que nem tentou foi só superado.
			for (const status of ["failed", "cancelled"] as const) {
				const ids = expired
					.filter((row) => row.attempts > 0 === (status === "failed"))
					.map(({ id }) => id);
				if (ids.length > 0) await deliveries.giveUp(ids, status);
			}
		}
		// Os avisos novos de cada pessoa saem juntos, um e-mail e um push. Quem repete fica no lote antigo.
		const newBatches = new Map<string, string>();
		const claimed: DeliveryRecord[] = [];
		for (const row of due) {
			if (expired.includes(row)) continue;
			let batchId = row.batchId;
			if (!batchId) {
				const group = row.digestOn ? row.id : `${row.channel} ${row.userId}`;
				batchId = newBatches.get(group) ?? crypto.randomUUID();
				newBatches.set(group, batchId);
			}
			const updated = await deliveries.startSending(row.id, {
				claimedAt: at,
				batchId,
				attempts: row.attempts + 1,
			});
			if (updated) claimed.push(updated);
		}
		const ids = claimed.flatMap(({ notificationId }) => notificationId ?? []);
		const related =
			ids.length === 0
				? []
				: await new NotificationRepository(tx).findByIds(ids);
		const byId = new Map(related.map((row) => [row.id, row]));
		return claimed.map((delivery) => ({
			delivery,
			notification: byId.get(delivery.notificationId ?? "") ?? null,
		}));
	});
}

export async function finishDeliveries(
	db: ModuleDb,
	ctx: RequestContext,
	items: readonly QueueItem[],
	outcome: Outcome,
	at: Date,
): Promise<void> {
	if (items.length === 0) return;
	await db.run(ctx, async ({ tx }) => {
		const deliveries = new DeliveryRepository(tx);
		for (const { delivery } of items) {
			const wait = RETRY_AFTER_MS[delivery.attempts - 1];
			await deliveries.finishSending(
				delivery.id,
				typeof outcome === "string"
					? {
							status: outcome,
							nextAttemptAt: null,
							lastError: null,
							...(outcome === "sent" ? { sentAt: at } : {}),
						}
					: {
							status: "failed",
							lastError: outcome.error.slice(0, 300),
							nextAttemptAt:
								outcome.retry && wait !== undefined
									? new Date(at.getTime() + wait)
									: null,
						},
			);
		}
	});
}
