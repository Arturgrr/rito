import type { RequestContext } from "@rito/module-kit";
import { NotificationRepository } from "../../repositories/notification-repository.ts";
import { type Alert, raiseAlerts } from "../alerts/raise-alerts.ts";
import type { AlertDeps } from "../alerts/react-to-event.ts";

/**
 * Lembretes calculados na hora, a partir da situação atual. Nada fica agendado com dado antigo, e a chave
 * de cada aviso (`dedupeKey`) impede repetição mesmo que a rotina rode muitas vezes.
 */
export async function raiseReminders(
	deps: AlertDeps,
	ctx: RequestContext,
	alerts: readonly Alert[],
): Promise<void> {
	const { db, identity, available, requestDelivery, now } = deps;
	if (alerts.length === 0) return;
	const members = await identity.listMembers(ctx);
	const queued = await db.run(ctx, async ({ tx }) => {
		const raised = await raiseAlerts(tx, ctx, members, alerts, {
			available,
			now: now(),
		});
		const notifications = new NotificationRepository(tx);
		for (const { subject, dedupeKey } of alerts) {
			if (subject.type !== "deadline") continue;
			// O lembrete novo diz o mesmo, com mais urgência: um aviso não lido por prazo basta.
			await notifications.markOthersRead(subject, dedupeKey, now());
		}
		return raised;
	});
	if (queued) await requestDelivery.execute(ctx);
}
