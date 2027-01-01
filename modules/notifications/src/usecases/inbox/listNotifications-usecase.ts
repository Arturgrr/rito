import type { ModuleDb } from "@rito/db";
import { assertHuman, type RequestContext } from "@rito/module-kit";
import { NotificationRepository } from "../../repositories/notification-repository.ts";

export class ListNotificationsUseCase {
	readonly #db: ModuleDb;

	constructor(deps: { db: ModuleDb }) {
		this.#db = deps.db;
	}

	async execute(
		ctx: RequestContext,
		{
			unreadOnly,
			page,
			pageSize,
		}: { unreadOnly: boolean; page: number; pageSize: number },
	) {
		assertHuman(ctx, "notification.list");
		const { userId } = ctx.actor;
		const { rows, total } = await this.#db.run(ctx, ({ tx }) =>
			new NotificationRepository(tx).listForUser(
				userId,
				{ unreadOnly },
				{ page, pageSize },
			),
		);
		return {
			items: rows.map((row) => ({
				id: row.id,
				category: row.category,
				title: row.title,
				body: row.body,
				path: row.path,
				readAt: row.readAt?.toISOString() ?? null,
				createdAt: row.createdAt.toISOString(),
			})),
			total,
			page,
			pageSize,
		};
	}
}
