import type {
	AgendaApi,
	CourtsApi,
	DeadlinesApi,
	IdentityApi,
	SystemApi,
} from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import type { JobQueue, Logger } from "@rito/module-kit";
import type { EmailProvider } from "../providers/email-provider.ts";
import type { PushProvider } from "../providers/push-provider.ts";
import { createAlertUseCases } from "./alerts/index.ts";
import { createDeliveryUseCases } from "./deliveries/index.ts";
import { RequestDeliveryUseCase } from "./deliveries/requestDelivery-usecase.ts";
import { SendDailyDigestUseCase } from "./digest/sendDailyDigest-usecase.ts";
import { CheckFailedTasksUseCase } from "./failed-tasks/checkFailedTasks-usecase.ts";
import { createInboxUseCases } from "./inbox/index.ts";
import { createPreferenceUseCases } from "./preferences/index.ts";
import { createPushUseCases } from "./push/index.ts";
import { createReminderUseCases } from "./reminders/index.ts";

export interface OtherModules {
	identity: IdentityApi;
	deadlines: DeadlinesApi;
	agenda: AgendaApi;
	courts: CourtsApi;
	system: SystemApi;
}

export function createNotificationUseCases(
	input: OtherModules & {
		db: ModuleDb;
		email: EmailProvider;
		/** `null` se o servidor não tem as chaves do push. */
		push: PushProvider | null;
		/** Base dos links nos avisos. */
		publicUrl: string;
		jobs: JobQueue;
		logger: Logger;
		now?: () => Date;
	},
) {
	const deps = {
		...input,
		now: input.now ?? (() => new Date()),
		available: { email: input.email.configured, push: input.push !== null },
		requestDelivery: new RequestDeliveryUseCase(input),
	};
	const deliveries = createDeliveryUseCases(deps);
	return {
		alerts: createAlertUseCases(deps),
		checkFailedTasks: new CheckFailedTasksUseCase(deps),
		deliveries,
		inbox: createInboxUseCases(deps),
		preferences: createPreferenceUseCases(deps),
		push: createPushUseCases(deps),
		reminders: createReminderUseCases(deps),
		sendDailyDigest: new SendDailyDigestUseCase({
			...deps,
			deliverNotifications: deliveries.deliverNotifications,
		}),
	};
}

export type NotificationUseCases = ReturnType<
	typeof createNotificationUseCases
>;
