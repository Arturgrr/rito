import type { JobDefinition } from "@rito/module-kit";
import { DELIVER_JOB } from "../usecases/deliveries/requestDelivery-usecase.ts";
import type { NotificationUseCases } from "../usecases/index.ts";

export function notificationJobs(
	useCases: NotificationUseCases,
): readonly JobDefinition[] {
	const { checkFailedTasks, deliveries, reminders, sendDailyDigest } = useCases;
	return [
		{
			name: "remind-deadlines",
			cron: "*/30 7-21 * * *",
			run: (ctx) => reminders.remindDeadlines.execute(ctx),
		},
		{
			name: "remind-appointments",
			cron: "*/10 * * * *",
			run: (ctx) => reminders.remindAppointments.execute(ctx),
		},
		{
			name: "check-failed-tasks",
			cron: "*/15 * * * *",
			run: (ctx) => checkFailedTasks.execute(ctx),
		},
		{
			// Repete durante a manhã para o resumo sair mesmo se o servidor estava parado às 7h.
			name: "send-daily-digest",
			cron: "0,20,40 7-11 * * *",
			run: (ctx) => sendDailyDigest.execute(ctx),
		},
		{
			name: DELIVER_JOB,
			cron: "*/5 * * * *",
			run: (ctx) => deliveries.deliverNotifications.execute(ctx),
		},
	];
}
