import type { ModuleDb } from "@rito/db";
import type { OutsideChannels } from "./channels.ts";
import { GetNotificationChannelsUseCase } from "./getNotificationChannels-usecase.ts";
import { ListNotificationPreferencesUseCase } from "./listNotificationPreferences-usecase.ts";
import { UpdateNotificationPreferenceUseCase } from "./updateNotificationPreference-usecase.ts";

export function createPreferenceUseCases(deps: {
	db: ModuleDb;
	available: OutsideChannels;
}) {
	return {
		getNotificationChannels: new GetNotificationChannelsUseCase(deps),
		listNotificationPreferences: new ListNotificationPreferencesUseCase(deps),
		updateNotificationPreference: new UpdateNotificationPreferenceUseCase(deps),
	};
}
