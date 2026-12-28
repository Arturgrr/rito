import type { NotificationsApi } from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import type { Mailer } from "@rito/mailer";
import type { ModuleDefinition } from "@rito/module-kit";
import { z } from "zod";
import { eventSubscriptions } from "./events/subscriptions.ts";
import { notificationsRoutes } from "./http/routes/notifications.ts";
import { notificationJobs } from "./jobs/notification-jobs.ts";
import { EmailProvider } from "./providers/email-provider.ts";
import { WebPushProvider } from "./providers/push-provider.ts";
import {
	createNotificationUseCases,
	type OtherModules,
} from "./usecases/index.ts";

export interface NotificationsDeps extends OtherModules {
	mailer: Mailer;
}

const VAPID = [
	"VAPID_PUBLIC_KEY",
	"VAPID_PRIVATE_KEY",
	"VAPID_SUBJECT",
] as const;

export const notificationsEnv = z
	.object({
		/** Base dos links nos avisos. A mesma do servidor. */
		PUBLIC_URL: z.url({ protocol: /^https?$/ }),
		/** Par gerado por `npx web-push generate-vapid-keys`. Sem ele, não há aviso por push. */
		VAPID_PUBLIC_KEY: z
			.string()
			.regex(/^B[A-Za-z0-9_-]{86}$/, "chave pública VAPID inválida")
			.optional(),
		VAPID_PRIVATE_KEY: z
			.string()
			.regex(/^[A-Za-z0-9_-]{43}$/, "chave privada VAPID inválida")
			.optional(),
		/** Contato do servidor para os serviços de push: `mailto:...` ou `https://...`. */
		VAPID_SUBJECT: z
			.string()
			.regex(/^(mailto:|https:\/\/)\S+$/, "use mailto: ou https://")
			.optional(),
	})
	.superRefine((env, issues) => {
		if (!VAPID.some((name) => env[name])) return;
		for (const name of VAPID) {
			if (env[name]) continue;
			issues.addIssue({
				code: "custom",
				path: [name],
				message: "as três variáveis VAPID precisam estar juntas",
			});
		}
	});

export const notificationsModule = {
	database: { name: "notifications" },
	env: notificationsEnv,
	create({ db, deps, env, jobs, logger }) {
		const {
			VAPID_PUBLIC_KEY: publicKey,
			VAPID_PRIVATE_KEY: privateKey,
			VAPID_SUBJECT: subject,
		} = env;
		const useCases = createNotificationUseCases({
			...deps,
			db,
			jobs,
			logger,
			email: new EmailProvider(deps),
			push:
				publicKey && privateKey && subject
					? new WebPushProvider({ publicKey, privateKey, subject })
					: null,
			publicUrl: env.PUBLIC_URL,
		});
		return {
			api: {},
			routes: { notifications: notificationsRoutes(useCases) },
			jobs: notificationJobs(useCases),
			subscriptions: eventSubscriptions(useCases.alerts),
			health: () => useCases.deliveries.getDeliveryHealth.execute(),
		};
	},
} satisfies ModuleDefinition<
	ModuleDb,
	typeof notificationsEnv,
	NotificationsDeps,
	NotificationsApi
>;
