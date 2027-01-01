import type { ModuleDb } from "@rito/db";
import { assertHuman, type RequestContext } from "@rito/module-kit";
import { DeliveryRepository } from "../../repositories/delivery-repository.ts";

export class ListNotificationDeliveriesUseCase {
	readonly #db: ModuleDb;

	constructor(deps: { db: ModuleDb }) {
		this.#db = deps.db;
	}

	/** Envios por e-mail e push da própria pessoa, para ela ver o que falhou. */
	async execute(
		ctx: RequestContext,
		{
			failedOnly,
			page,
			pageSize,
		}: { failedOnly: boolean; page: number; pageSize: number },
	) {
		assertHuman(ctx, "notification_delivery.list");
		const { userId } = ctx.actor;
		const { rows, total } = await this.#db.run(ctx, ({ tx }) =>
			new DeliveryRepository(tx).listForUser(
				userId,
				{ failedOnly },
				{ page, pageSize },
			),
		);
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
			total,
			page,
			pageSize,
		};
	}
}
