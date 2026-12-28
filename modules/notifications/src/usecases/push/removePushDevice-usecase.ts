import type { ModuleDb } from "@rito/db";
import { assertHuman, type RequestContext } from "@rito/module-kit";
import { PushSubscriptionRepository } from "../../repositories/push-subscription-repository.ts";
import { auditRemoval } from "./subscription-audit.ts";

/** Para um aparelho perdido, de que a pessoa não tem mais o endereço. */
export class RemovePushDeviceUseCase {
	readonly #db: ModuleDb;

	constructor(deps: { db: ModuleDb }) {
		this.#db = deps.db;
	}

	async execute(ctx: RequestContext, id: string): Promise<void> {
		assertHuman(ctx, "push_subscription.delete");
		const { userId } = ctx.actor;
		await this.#db.run(ctx, async ({ tx, audit }) => {
			const subscriptions = new PushSubscriptionRepository(tx);
			if (await subscriptions.removeById(userId, id)) await auditRemoval(audit);
		});
	}
}
