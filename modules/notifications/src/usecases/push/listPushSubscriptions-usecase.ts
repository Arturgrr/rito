import { createHash } from "node:crypto";
import type { ModuleDb } from "@rito/db";
import { assertHuman, type RequestContext } from "@rito/module-kit";
import { pushServiceOf } from "../../providers/push-provider.ts";
import { PushSubscriptionRepository } from "../../repositories/push-subscription-repository.ts";

export interface PushDeviceView {
	id: string;
	/** SHA-256 do endereço, em hexadecimal. O endereço completo funciona como senha e não sai daqui. */
	endpointHash: string;
	service: string | null;
	createdAt: string;
}

export class ListPushSubscriptionsUseCase {
	readonly #db: ModuleDb;

	constructor(deps: { db: ModuleDb }) {
		this.#db = deps.db;
	}

	async execute(ctx: RequestContext): Promise<PushDeviceView[]> {
		assertHuman(ctx, "push_subscription.list");
		const { userId } = ctx.actor;
		const rows = await this.#db.run(ctx, ({ tx }) =>
			new PushSubscriptionRepository(tx).listByUser(userId),
		);
		return rows.map(({ id, endpoint, createdAt }) => ({
			id,
			endpointHash: createHash("sha256").update(endpoint).digest("hex"),
			service: pushServiceOf(new URL(endpoint).hostname),
			createdAt: createdAt.toISOString(),
		}));
	}
}
