import type { DeadlineSummary, DeadlinesApi } from "@rito/contracts";
import {
	addDays,
	type CivilDate,
	daysBetween,
	type RequestContext,
	today,
} from "@rito/module-kit";
import { NotificationRepository } from "../../repositories/notification-repository.ts";
import { OldArrivalRepository } from "../../repositories/old-arrival-repository.ts";
import { refreshDeadlineAlerts } from "../alerts/deadline-alerts.ts";
import {
	deadlineMilestone,
	deadlineReminder,
	deadlineState,
	isReading,
} from "../alerts/deadline-texts.ts";
import { OLD_AFTER_DAYS } from "../alerts/old-arrivals.ts";
import type { AlertDeps } from "../alerts/react-to-event.ts";
import { raiseReminders } from "./raise-reminders.ts";
import { remindReadings } from "./reading-reminders.ts";

const LOOK_AHEAD_DAYS = 5;

export class RemindDeadlinesUseCase {
	readonly #deps: AlertDeps & { deadlines: DeadlinesApi };

	constructor(deps: AlertDeps & { deadlines: DeadlinesApi }) {
		this.#deps = deps;
	}

	async execute(ctx: RequestContext): Promise<void> {
		const { db, identity, deadlines, available, requestDelivery, now } =
			this.#deps;
		const on = today(now());
		const until = addDays(on, LOOK_AHEAD_DAYS);
		const pending = await deadlines.listPending(ctx, { until });
		const arrivals = await this.#settleOutdated(ctx, pending, { on, until });
		const members = await identity.listMembers(ctx);
		const queued = await db.run(ctx, ({ tx }) =>
			remindReadings(tx, ctx, members, pending, { available, now: now(), on }),
		);
		if (queued) await requestDelivery.execute(ctx);
		await raiseReminders(
			this.#deps,
			ctx,
			pending.flatMap((deadline) => {
				if (isReading(deadline)) return [];
				const milestone = deadlineMilestone(deadline, on);
				if (!milestone) return [];
				const arrivedOn = arrivals.get(deadline.id);
				// Já tinha passado havia dias quando a publicação antiga chegou: fica no aviso agrupado e no resumo.
				const grouped =
					deadline.status === "proposed" &&
					milestone.stage === "overdue" &&
					arrivedOn !== undefined &&
					daysBetween(milestone.date, arrivedOn) > OLD_AFTER_DAYS;
				return grouped ? [] : [deadlineReminder(deadline, on, milestone)];
			}),
		);
	}

	/**
	 * Reserva para o caso de o evento de mudança do prazo atrasar ou falhar. Devolve o dia em que cada prazo
	 * de publicação antiga chegou.
	 */
	async #settleOutdated(
		ctx: RequestContext,
		pending: readonly DeadlineSummary[],
		{ on, until }: { on: CivilDate; until: CivilDate },
	): Promise<Map<string, CivilDate>> {
		const current = new Map(pending.map((item) => [item.id, item]));
		return this.#deps.db.run(ctx, async ({ tx }) => {
			const notifications = new NotificationRepository(tx);
			const arrivals = await new OldArrivalRepository(
				tx,
			).listDeadlineArrivals();
			const shown = await notifications.listUnsettledDeadlines(
				addDays(until, 1),
			);
			const stale = shown.filter((item) => {
				const deadline = current.get(item.deadlineId);
				return !deadline || deadlineState(deadline) !== item.state;
			});
			if (stale.length === 0) return arrivals;
			for (const id of new Set(stale.map((item) => item.deadlineId))) {
				const deadline = current.get(id);
				if (deadline) await refreshDeadlineAlerts(tx, deadline, on);
			}
			await notifications.settle(stale.map(({ id }) => id));
			return arrivals;
		});
	}
}
