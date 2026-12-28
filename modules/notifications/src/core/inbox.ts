import type { ModuleDb } from "@rito/db";
import { assertHuman, notFound, type RequestContext } from "@rito/module-kit";
import { and, desc, eq, isNull, lte, type SQL } from "drizzle-orm";
import { deliveries, notifications } from "../database/schema/index.ts";

interface Page {
	page: number;
	pageSize: number;
}

/** Cada pessoa vê e marca só os próprios avisos. */
export function createInboxService(db: ModuleDb) {
	const mine = (userId: string, ...others: (SQL | undefined)[]) =>
		and(
			eq(notifications.userId, userId),
			eq(notifications.inApp, true),
			...others,
		);

	return {
		async list(ctx: RequestContext, filter: Page & { unreadOnly: boolean }) {
			assertHuman(ctx, "notification.list");
			const where = mine(
				ctx.actor.userId,
				filter.unreadOnly ? isNull(notifications.readAt) : undefined,
			);
			return db.run(ctx, async ({ tx }) => {
				const rows = await tx
					.select()
					.from(notifications)
					.where(where)
					.orderBy(desc(notifications.id))
					.limit(filter.pageSize)
					.offset((filter.page - 1) * filter.pageSize);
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
					total: await tx.$count(notifications, where),
					page: filter.page,
					pageSize: filter.pageSize,
				};
			});
		},

		async unreadCount(ctx: RequestContext) {
			assertHuman(ctx, "notification.count");
			const where = mine(ctx.actor.userId, isNull(notifications.readAt));
			return db.run(ctx, async ({ tx }) => ({
				unread: await tx.$count(notifications, where),
			}));
		},

		async markRead(ctx: RequestContext, id: string) {
			assertHuman(ctx, "notification.mark_read");
			const where = mine(ctx.actor.userId, eq(notifications.id, id));
			await db.run(ctx, async ({ tx }) => {
				const [row] = await tx
					.select({ readAt: notifications.readAt })
					.from(notifications)
					.where(where);
				if (!row) throw notFound("Aviso");
				if (row.readAt) return;
				await tx.update(notifications).set({ readAt: new Date() }).where(where);
			});
		},

		/** `lastSeenId`: o que chegou depois de a tela abrir continua não lido. */
		async markAllRead(ctx: RequestContext, lastSeenId: string) {
			assertHuman(ctx, "notification.mark_all_read");
			const where = mine(
				ctx.actor.userId,
				isNull(notifications.readAt),
				lte(notifications.id, lastSeenId),
			);
			await db.run(ctx, ({ tx }) =>
				tx.update(notifications).set({ readAt: new Date() }).where(where),
			);
		},

		/** Envios por e-mail e push da própria pessoa, para ela ver o que falhou. */
		async listDeliveries(
			ctx: RequestContext,
			filter: Page & { failedOnly: boolean },
		) {
			assertHuman(ctx, "notification_delivery.list");
			const where = and(
				eq(deliveries.userId, ctx.actor.userId),
				filter.failedOnly ? eq(deliveries.status, "failed") : undefined,
			);
			return db.run(ctx, async ({ tx }) => {
				const rows = await tx
					.select({ delivery: deliveries, title: notifications.title })
					.from(deliveries)
					.leftJoin(
						notifications,
						eq(notifications.id, deliveries.notificationId),
					)
					.where(where)
					.orderBy(desc(deliveries.id))
					.limit(filter.pageSize)
					.offset((filter.page - 1) * filter.pageSize);
				return {
					items: rows.map(({ delivery, title }) => ({
						id: delivery.id,
						channel: delivery.channel,
						title: title ?? "Resumo da manhã",
						status: delivery.status,
						attempts: delivery.attempts,
						lastError: delivery.lastError,
						willRetry:
							delivery.status === "failed" && delivery.nextAttemptAt !== null,
						createdAt: delivery.createdAt.toISOString(),
						sentAt: delivery.sentAt?.toISOString() ?? null,
					})),
					total: await tx.$count(deliveries, where),
					page: filter.page,
					pageSize: filter.pageSize,
				};
			});
		},
	};
}
