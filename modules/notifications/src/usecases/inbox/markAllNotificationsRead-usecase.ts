import type { ModuleDb } from "@rito/db";
import { assertHuman, type RequestContext } from "@rito/module-kit";
import { NotificationRepository } from "../../repositories/notification-repository.ts";

export class MarkAllNotificationsReadUseCase {
	readonly #db: ModuleDb;

	constructor(deps: { db: ModuleDb }) {
		this.#db = deps.db;
	}

	/** `lastSeenId`: o que chegou depois de a tela abrir continua não lido. */
	async execute(ctx: RequestContext, lastSeenId: string): Promise<void> {
		assertHuman(ctx, "notification.mark_all_read");
		const { userId } = ctx.actor;
		await this.#db.run(ctx, ({ tx }) =>
			new NotificationRepository(tx).markReadUntil(
				userId,
				lastSeenId,
				new Date(),
			),
		);
	}
}
