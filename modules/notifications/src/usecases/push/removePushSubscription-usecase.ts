import type { ModuleDb } from "@rito/db";
import { assertHuman, type RequestContext } from "@rito/module-kit";
import { PushSubscriptionRepository } from "../../repositories/push-subscription-repository.ts";
import { auditRemoval } from "./subscription-audit.ts";

export class RemovePushSubscriptionUseCase {
	readonly #db: ModuleDb;

	constructor(deps: { db: ModuleDb }) {
		this.#db = deps.db;
	}

	async execute(ctx: RequestContext, endpoint: string): Promise<void> {
		assertHuman(ctx, "push_subscription.delete");
		const { userId } = ctx.actor;
		await this.#db.run(ctx, async ({ tx, audit }) => {
			const subscriptions = new PushSubscriptionRepository(tx);
			if (await subscriptions.removeByEndpoint(userId, endpoint))
				await auditRemoval(audit);
		});
	}
}
