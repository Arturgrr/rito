import {
	type DeliverNotificationsDeps,
	DeliverNotificationsUseCase,
} from "./deliverNotifications-usecase.ts";
import { GetDeliveryHealthUseCase } from "./getDeliveryHealth-usecase.ts";
import { ListNotificationDeliveriesUseCase } from "./listNotificationDeliveries-usecase.ts";

export function createDeliveryUseCases(deps: DeliverNotificationsDeps) {
	return {
		deliverNotifications: new DeliverNotificationsUseCase(deps),
		getDeliveryHealth: new GetDeliveryHealthUseCase(deps),
		listNotificationDeliveries: new ListNotificationDeliveriesUseCase(deps),
	};
}
