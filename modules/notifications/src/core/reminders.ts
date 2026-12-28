import type { AgendaApi, DeadlinesApi, IdentityApi } from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import {
	addDays,
	daysBetween,
	type RequestContext,
	today,
} from "@rito/module-kit";
import { and, eq, inArray, isNull, like, lt, ne } from "drizzle-orm";
import { notifications } from "../database/schema/index.ts";
import {
	type Alert,
	aboutSubject,
	isUnsettled,
	type OutsideChannels,
	raiseAlerts,
	settleAlerts,
} from "./alerts.ts";
import { appointmentsAround, isUpcoming } from "./current-state.ts";
import { refreshDeadlineAlerts } from "./deadline-alerts.ts";
import {
	appointmentReminder,
	appointmentStage,
	deadlineMilestone,
	deadlineReminder,
	deadlineState,
	isReading,
} from "./messages.ts";
import { OLD_AFTER_DAYS, oldDeadlineArrivals } from "./old-arrivals.ts";
import { remindReadings } from "./reading-reminders.ts";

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
		const queued = await db.run(ctx, async (uow) => {
			const raised = await raiseAlerts(uow, ctx, members, alerts, {
				available,
				now: now(),
			});
			for (const { subject, dedupeKey } of alerts) {
				if (subject.type !== "deadline") continue;
				// O lembrete novo diz o mesmo, com mais urgência: um aviso não lido por prazo basta.
				await uow.tx
					.update(notifications)
					.set({ readAt: now() })
					.where(
						and(
							aboutSubject(subject),
							ne(notifications.dedupeKey, dedupeKey),
							isNull(notifications.readAt),
						),
					);
			}
			return raised;
		});
		if (queued) await requestDelivery(ctx);
	}

	/** Descartar a proposta de um agente não gera evento. */
	async function settleDecidedProposals(ctx: RequestContext) {
		const shown = await db.run(ctx, ({ tx }) =>
			tx
				.select({
					id: notifications.id,
					appointmentId: notifications.subjectId,
					startsAt: notifications.subjectState,
				})
				.from(notifications)
				.where(
					and(
						eq(notifications.subjectType, "appointment"),
						like(notifications.dedupeKey, "%:proposed"),
					),
				),
		);
		if (shown.length === 0) return;
		const appointments = await appointmentsAround(
			deps.agenda,
			ctx,
			shown.flatMap(({ startsAt }) => startsAt ?? []),
		);
		const waiting = new Set(
			appointments
				.filter(({ status }) => status === "proposed")
				.map(({ id }) => id),
		);
		const decided = shown.filter((item) => !waiting.has(item.appointmentId));
		if (decided.length === 0) return;
		await db.run(ctx, ({ tx }) =>
			settleAlerts(
				tx,
				inArray(
					notifications.id,
					decided.map(({ id }) => id),
				),
			),
		);
	}

	return {
		async remindDeadlines(ctx: RequestContext): Promise<void> {
			const on = today(now());
			const until = addDays(on, LOOK_AHEAD_DAYS);
			const pending = await deps.deadlines.listPending(ctx, { until });
			const current = new Map(pending.map((item) => [item.id, item]));
			const arrivals = await db.run(ctx, async ({ tx }) => {
				const old = await oldDeadlineArrivals(tx);
				// Reserva para o caso de o evento de mudança do prazo atrasar ou falhar.
				const shown = await tx
					.select({
						id: notifications.id,
						deadlineId: notifications.subjectId,
						state: notifications.subjectState,
					})
					.from(notifications)
					.where(
						and(
							eq(notifications.subjectType, "deadline"),
							isUnsettled,
							lt(notifications.subjectState, addDays(until, 1)),
						),
					);
				const stale = shown.filter((item) => {
					const deadline = current.get(item.deadlineId);
					return !deadline || deadlineState(deadline) !== item.state;
				});
				if (stale.length === 0) return old;
				for (const id of new Set(stale.map((item) => item.deadlineId))) {
					const deadline = current.get(id);
					if (deadline) await refreshDeadlineAlerts(tx, deadline, on);
				}
				await settleAlerts(
					tx,
					inArray(
						notifications.id,
						stale.map(({ id }) => id),
					),
				);
				return old;
			});
			const members = await deps.identity.listMembers(ctx);
			const queued = await db.run(ctx, (uow) =>
				remindReadings(uow, ctx, members, pending, {
					available,
					now: now(),
					on,
				}),
			);
			if (queued) await requestDelivery(ctx);
			await raise(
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
		},

		async remindAppointments(ctx: RequestContext): Promise<void> {
			await settleDecidedProposals(ctx);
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
