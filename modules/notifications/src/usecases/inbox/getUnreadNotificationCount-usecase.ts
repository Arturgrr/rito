import type { ModuleDb } from "@rito/db";
import { assertHuman, type RequestContext } from "@rito/module-kit";
import { NotificationRepository } from "../../repositories/notification-repository.ts";

export class GetUnreadNotificationCountUseCase {
	readonly #db: ModuleDb;

	constructor(deps: { db: ModuleDb }) {
		this.#db = deps.db;
	}

	async execute(ctx: RequestContext) {
		assertHuman(ctx, "notification.count");
		const { userId } = ctx.actor;
		return this.#db.run(ctx, async ({ tx }) => ({
			unread: await new NotificationRepository(tx).countUnread(userId),
		}));
	}
}
