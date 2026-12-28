import type { ModuleDb } from "@rito/db";
import type { PushProvider } from "../../providers/push-provider.ts";
import { AddPushSubscriptionUseCase } from "./addPushSubscription-usecase.ts";
import { GetPushPublicKeyUseCase } from "./getPushPublicKey-usecase.ts";
import { ListPushSubscriptionsUseCase } from "./listPushSubscriptions-usecase.ts";
import { RemovePushDeviceUseCase } from "./removePushDevice-usecase.ts";
import { RemovePushSubscriptionUseCase } from "./removePushSubscription-usecase.ts";

export function createPushUseCases(deps: {
	db: ModuleDb;
	push: PushProvider | null;
}) {
	return {
		addPushSubscription: new AddPushSubscriptionUseCase(deps),
		getPushPublicKey: new GetPushPublicKeyUseCase(deps),
		listPushSubscriptions: new ListPushSubscriptionsUseCase(deps),
		removePushDevice: new RemovePushDeviceUseCase(deps),
		removePushSubscription: new RemovePushSubscriptionUseCase(deps),
	};
}
