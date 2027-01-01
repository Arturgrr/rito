import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { NotificationUseCases } from "../../usecases/index.ts";
import { listNotificationDeliveriesController } from "../controllers/deliveries/listNotificationDeliveries-controller.ts";
import { getUnreadNotificationCountController } from "../controllers/inbox/getUnreadNotificationCount-controller.ts";
import { listNotificationsController } from "../controllers/inbox/listNotifications-controller.ts";
import { markAllNotificationsReadController } from "../controllers/inbox/markAllNotificationsRead-controller.ts";
import { markNotificationReadController } from "../controllers/inbox/markNotificationRead-controller.ts";
import { getNotificationChannelsController } from "../controllers/preferences/getNotificationChannels-controller.ts";
import { listNotificationPreferencesController } from "../controllers/preferences/listNotificationPreferences-controller.ts";
import { updateNotificationPreferenceController } from "../controllers/preferences/updateNotificationPreference-controller.ts";
import { addPushSubscriptionController } from "../controllers/push/addPushSubscription-controller.ts";
import { getPushPublicKeyController } from "../controllers/push/getPushPublicKey-controller.ts";
import { listPushSubscriptionsController } from "../controllers/push/listPushSubscriptions-controller.ts";
import { removePushDeviceController } from "../controllers/push/removePushDevice-controller.ts";
import { removePushSubscriptionController } from "../controllers/push/removePushSubscription-controller.ts";

export function notificationsRoutes(
	useCases: NotificationUseCases,
): FastifyPluginAsyncZod {
	const { inbox, deliveries, preferences, push } = useCases;
	return async (app) => {
		app.register(listNotificationsController(inbox.listNotifications));
		app.register(
			getUnreadNotificationCountController(inbox.getUnreadNotificationCount),
		);
		app.register(markNotificationReadController(inbox.markNotificationRead));
		app.register(
			markAllNotificationsReadController(inbox.markAllNotificationsRead),
		);
		app.register(
			listNotificationDeliveriesController(
				deliveries.listNotificationDeliveries,
			),
		);
		app.register(
			getNotificationChannelsController(preferences.getNotificationChannels),
		);
		app.register(
			listNotificationPreferencesController(
				preferences.listNotificationPreferences,
			),
		);
		app.register(
			updateNotificationPreferenceController(
				preferences.updateNotificationPreference,
			),
		);
		app.register(getPushPublicKeyController(push.getPushPublicKey));
		app.register(addPushSubscriptionController(push.addPushSubscription));
		app.register(listPushSubscriptionsController(push.listPushSubscriptions));
		app.register(removePushDeviceController(push.removePushDevice));
		app.register(removePushSubscriptionController(push.removePushSubscription));
	};
}
