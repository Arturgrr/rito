import type { ModuleDb } from "@rito/db";
import { GetUnreadNotificationCountUseCase } from "./getUnreadNotificationCount-usecase.ts";
import { ListNotificationsUseCase } from "./listNotifications-usecase.ts";
import { MarkAllNotificationsReadUseCase } from "./markAllNotificationsRead-usecase.ts";
import { MarkNotificationReadUseCase } from "./markNotificationRead-usecase.ts";

export function createInboxUseCases(deps: { db: ModuleDb }) {
	return {
		getUnreadNotificationCount: new GetUnreadNotificationCountUseCase(deps),
		listNotifications: new ListNotificationsUseCase(deps),
		markAllNotificationsRead: new MarkAllNotificationsReadUseCase(deps),
		markNotificationRead: new MarkNotificationReadUseCase(deps),
	};
}
