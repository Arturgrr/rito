import type { SystemApi } from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import type { Mailer } from "@rito/mailer";
import type {
	JobDefinition,
	JobQueue,
	Logger,
	ModuleHealth,
	RequestContext,
} from "@rito/module-kit";
import { createDeliveryService } from "./delivery.ts";
import { type EventAlertDeps, eventAlerts } from "./event-alerts.ts";
import { createFailedTaskCheck } from "./failed-tasks.ts";
import { createInboxService } from "./inbox.ts";
import { createPreferenceService } from "./preferences.ts";
import { createPushService, type PushSender } from "./push.ts";
import { createReminders } from "./reminders.ts";

export interface NotificationsDeps extends EventAlertDeps {
	system: SystemApi;
	mailer: Mailer;
}

export type NotificationsService = ReturnType<typeof createNotifications>;

const DELIVER_JOB = "deliver-notifications";
/** Junta num e-mail só as publicações que chegam na mesma consulta ao DJEN. */
const GROUPING_SECONDS = 60;

export function createNotifications(input: {
	db: ModuleDb;
	deps: NotificationsDeps;
	push: PushSender | null;
	publicUrl: string;
	jobs: JobQueue;
	logger: Logger;
	now?: () => Date;
}) {
	const { db, deps, push, publicUrl, jobs, logger } = input;
	const { mailer } = deps;
	const now = input.now ?? (() => new Date());
	const available = { email: mailer.configured, push: push !== null };

	async function requestDelivery(ctx: RequestContext) {
		try {
			await jobs.enqueue(
				ctx,
				DELIVER_JOB,
				{},
				{ singletonKey: "soon", startAfterSeconds: GROUPING_SECONDS },
			);
		} catch (error) {
			// O aviso já está gravado e a rotina de 5 em 5 minutos o envia.
			logger.warn({ err: error }, "could not enqueue delivery");
		}
	}

	const shared = { db, deps, available, requestDelivery, now };
	const delivery = createDeliveryService({
		db,
		deps,
		mailer,
		push,
		publicUrl,
		logger,
		now,
	});
	const reminders = createReminders(shared);

	const cronJobs: readonly JobDefinition[] = [
		{
			name: "remind-deadlines",
			cron: "*/30 7-21 * * *",
			run: (ctx) => reminders.remindDeadlines(ctx),
		},
		{
			name: "remind-appointments",
			cron: "*/10 * * * *",
			run: (ctx) => reminders.remindAppointments(ctx),
		},
		{
			name: "check-failed-tasks",
			cron: "*/15 * * * *",
			run: createFailedTaskCheck(shared),
		},
		{
			// Repete durante a manhã para o resumo sair mesmo se o servidor estava parado às 7h.
			name: "send-daily-digest",
			cron: "0,20,40 7-11 * * *",
			async run(ctx) {
				await delivery.queueDigest(ctx);
				await delivery.deliverPending(ctx);
			},
		},
		{
			name: DELIVER_JOB,
			cron: "*/5 * * * *",
			run: (ctx) => delivery.deliverPending(ctx),
		},
	];

	return {
		inbox: createInboxService(db),
		preferences: createPreferenceService(db),
		push: createPushService(db, push),
		subscriptions: eventAlerts({ ...shared, logger }),
		jobs: cronJobs,
		channels: () => available,

		async health(): Promise<ModuleHealth> {
			if (!mailer.configured) {
				return {
					status: "degraded",
					detail: `E-mail não configurado: lembretes e resumo da manhã não saem por e-mail. Os avisos aparecem ${push ? "no Rito e por push" : "só dentro do Rito"}.`,
				};
			}
			if (delivery.isMailFailing()) {
				return {
					status: "degraded",
					detail:
						"O último e-mail não saiu. O Rito vai tentar de novo; confira os avisos na tela.",
				};
			}
			return { status: "ok" };
		},
	};
}
