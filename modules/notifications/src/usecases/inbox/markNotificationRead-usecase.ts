import type { ModuleDb } from "@rito/db";
import { assertHuman, notFound, type RequestContext } from "@rito/module-kit";
import { NotificationRepository } from "../../repositories/notification-repository.ts";

/** Cada pessoa marca só os próprios avisos. */
export class MarkNotificationReadUseCase {
	readonly #db: ModuleDb;

	constructor(deps: { db: ModuleDb }) {
		this.#db = deps.db;
	}

	async execute(ctx: RequestContext, id: string): Promise<void> {
		assertHuman(ctx, "notification.mark_read");
		const { userId } = ctx.actor;
		await this.#db.run(ctx, async ({ tx }) => {
			const notifications = new NotificationRepository(tx);
			const found = await notifications.findReadState(userId, id);
			if (!found) throw notFound("Aviso");
			if (found.readAt) return;
			await notifications.markRead(userId, id, new Date());
		});
	}
}
