import type { AgendaApi, DeadlinesApi, IdentityApi } from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import { addDays, type RequestContext, today } from "@rito/module-kit";
import { and, eq, inArray, isNull, lte } from "drizzle-orm";
import { notifications } from "../persistence/schema.ts";
import {
	type Alert,
	type OutsideChannels,
	raiseAlerts,
	settleAlerts,
} from "./alerts.ts";
import { deadlineStates, isUpcoming } from "./current-state.ts";
import {
	appointmentReminder,
	appointmentStage,
	deadlineReminder,
	deadlineStage,
} from "./messages.ts";

const LOOK_AHEAD_DAYS = 5;

/**
 * Lembretes calculados na hora, a partir da situação atual. Nada fica agendado com dado antigo, e a chave
 * de cada aviso (`dedupeKey`) impede repetição mesmo que a rotina rode muitas vezes.
 */
export function createReminders(input: {
	db: ModuleDb;
	deps: { identity: IdentityApi; deadlines: DeadlinesApi; agenda: AgendaApi };
	available: OutsideChannels;
	requestDelivery: (ctx: RequestContext) => Promise<void>;
	now: () => Date;
}) {
	const { db, deps, available, requestDelivery, now } = input;

	async function raise(ctx: RequestContext, alerts: Alert[]) {
		if (alerts.length === 0) return;
		const members = await deps.identity.listMembers(ctx);
		const queued = await db.run(ctx, (uow) =>
			raiseAlerts(uow, ctx, members, alerts, { available, now: now() }),
		);
		if (queued) await requestDelivery(ctx);
	}

	return {
		async remindDeadlines(ctx: RequestContext): Promise<void> {
			const on = today(now());
			const until = addDays(on, LOOK_AHEAD_DAYS);
			const pending = await deps.deadlines.listPending(ctx, { until });
			const current = deadlineStates(pending);
			await db.run(ctx, async ({ tx }) => {
				// Dispensar ou remarcar não gera evento: o aviso antigo sai da lista por aqui.
				const shown = await tx
					.select({
						id: notifications.id,
						deadlineId: notifications.subjectId,
						dueOn: notifications.subjectState,
					})
					.from(notifications)
					.where(
						and(
							eq(notifications.subjectType, "deadline"),
							isNull(notifications.readAt),
							lte(notifications.subjectState, until),
						),
					);
				const stale = shown.filter(
					(item) => current.get(item.deadlineId) !== item.dueOn,
				);
				if (stale.length === 0) return;
				await settleAlerts(
					tx,
					inArray(
						notifications.id,
						stale.map(({ id }) => id),
					),
				);
			});
			await raise(
				ctx,
				pending.flatMap((deadline) => {
					const stage = deadlineStage(deadline.dueOn, on);
					return stage ? [deadlineReminder(deadline, stage)] : [];
				}),
			);
		},

		async remindAppointments(ctx: RequestContext): Promise<void> {
			const at = now();
			const upcoming = await deps.agenda.listBetween(ctx, {
				from: at.toISOString(),
				to: new Date(at.getTime() + 25 * 3_600_000).toISOString(),
			});
			await raise(
				ctx,
				upcoming.filter(isUpcoming).flatMap((item) => {
					const stage = appointmentStage(item, at);
					return stage ? [appointmentReminder(item, stage)] : [];
				}),
			);
		},
	};
}
