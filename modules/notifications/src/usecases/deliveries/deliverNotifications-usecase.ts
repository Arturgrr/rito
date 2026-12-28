import type { Member } from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import type { CivilDate, Logger, RequestContext } from "@rito/module-kit";
import type { EmailProvider } from "../../providers/email-provider.ts";
import type { PushProvider } from "../../providers/push-provider.ts";
import { NotificationRepository } from "../../repositories/notification-repository.ts";
import { OldArrivalRepository } from "../../repositories/old-arrival-repository.ts";
import { loadCurrentState } from "../alerts/current-state.ts";
import { composeDigest, isWeekend } from "../digest/compose-digest.ts";
import { type DigestSources, gatherDigest } from "../digest/gather-digest.ts";
import { summarizeAlerts } from "./alert-message.ts";
import {
	claimDueDeliveries,
	finishDeliveries,
	type QueueItem,
} from "./delivery-queue.ts";
import { renderEmail } from "./email-content.ts";
import { type Outcome, reasonOf } from "./outcome.ts";
import { sendEmail } from "./send-email.ts";
import { sendPush } from "./send-push.ts";

const MAX_EMAIL_LINES = 20;
const MAX_PUSH_LINES = 3;

export interface DeliverNotificationsDeps extends DigestSources {
	db: ModuleDb;
	email: EmailProvider;
	push: PushProvider | null;
	publicUrl: string;
	logger: Logger;
	now: () => Date;
}

/** Envia o que está na fila. A rede fica sempre fora da transação: reserva, envia e só então anota. */
export class DeliverNotificationsUseCase {
	readonly #deps: DeliverNotificationsDeps;

	constructor(deps: DeliverNotificationsDeps) {
		this.#deps = deps;
	}

	async execute(ctx: RequestContext): Promise<void> {
		const { db, identity, logger, now } = this.#deps;
		// Antes de reservar: se a lista de pessoas falhar, a fila continua intacta para a próxima rodada.
		const members = await identity.listMembers(ctx);
		const claimed = await claimDueDeliveries(db, ctx, now());
		if (claimed.length === 0) return;
		const { current, stale } = await this.#splitStale(ctx, claimed);
		await finishDeliveries(db, ctx, stale, "cancelled", now());
		const batches = Map.groupBy(current, ({ delivery }) => delivery.batchId);
		for (const items of batches.values()) {
			// Um lote com erro não pode segurar os avisos dos outros.
			try {
				const outcome = await this.#sendBatch(ctx, members, items);
				await finishDeliveries(db, ctx, items, outcome, now());
			} catch (error) {
				logger.error({ err: error }, "delivery batch failed");
				await finishDeliveries(
					db,
					ctx,
					items,
					{ error: reasonOf(error), retry: true },
					now(),
				);
			}
		}
	}

	/** Se não der para conferir, envia: um lembrete a mais incomoda, um a menos perde prazo. */
	async #splitStale(ctx: RequestContext, items: readonly QueueItem[]) {
		const subjectOf = ({ notification }: QueueItem) =>
			notification?.needsRecheck
				? {
						type: notification.subjectType,
						id: notification.subjectId,
						state: notification.subjectState,
					}
				: null;
		try {
			const isCurrent = await loadCurrentState(
				this.#deps,
				ctx,
				items.flatMap((item) => subjectOf(item) ?? []),
			);
			const valid = (item: QueueItem) => {
				const subject = subjectOf(item);
				return subject === null || isCurrent(subject);
			};
			return {
				current: items.filter(valid),
				stale: items.filter((item) => !valid(item)),
			};
		} catch (error) {
			this.#deps.logger.warn({ err: error }, "could not recheck reminders");
			return { current: items, stale: [] };
		}
	}

	async #sendBatch(
		ctx: RequestContext,
		members: readonly Member[],
		items: readonly QueueItem[],
	): Promise<Outcome> {
		const [first] = items;
		const member = members.find(
			({ userId }) => userId === first?.delivery.userId,
		);
		// Quem saiu do escritório não recebe mais nada dele.
		if (!first || !member) return "cancelled";
		const { digestOn, channel, id } = first.delivery;
		const batchId = first.delivery.batchId ?? id;
		if (digestOn) return this.#sendDigest(ctx, member, batchId, digestOn);
		const alerts = items.flatMap(({ notification }) => notification ?? []);
		if (alerts.length === 0) return "cancelled";
		if (channel === "push") {
			return sendPush(
				this.#deps,
				ctx,
				member.userId,
				batchId,
				summarizeAlerts(alerts, MAX_PUSH_LINES),
			);
		}
		const { subject, lines } = summarizeAlerts(alerts, MAX_EMAIL_LINES);
		return sendEmail(
			this.#deps,
			member.email,
			batchId,
			renderEmail({
				subject: `Rito: ${subject}`,
				sections: [{ lines }],
				publicUrl: this.#deps.publicUrl,
			}),
		);
	}

	async #sendDigest(
		ctx: RequestContext,
		member: Member,
		batchId: string,
		on: CivilDate,
	): Promise<Outcome> {
		const { db, logger, now, publicUrl } = this.#deps;
		const own = await db.run(ctx, async ({ tx }) => ({
			// Há no máximo um aviso não lido por processo.
			movements: await new NotificationRepository(tx).countUnread(
				member.userId,
				"movement",
			),
			oldNotices:
				(await new OldArrivalRepository(tx).summarizeNotices()) ?? null,
		}));
		const digest = composeDigest({
			...(await gatherDigest(this.#deps, ctx, { on, now: now(), logger })),
			...own,
		});
		if (digest.quiet && isWeekend(on)) return "cancelled";
		return sendEmail(
			this.#deps,
			member.email,
			batchId,
			renderEmail({ ...digest, publicUrl }),
		);
	}
}
