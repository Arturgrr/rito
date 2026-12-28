import type { IdentityApi } from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import { type RequestContext, today } from "@rito/module-kit";
import type { EmailProvider } from "../../providers/email-provider.ts";
import { DeliveryRepository } from "../../repositories/delivery-repository.ts";
import { PreferenceRepository } from "../../repositories/preference-repository.ts";
import type { DeliverNotificationsUseCase } from "../deliveries/deliverNotifications-usecase.ts";
import { loadChannels } from "../preferences/channels.ts";
import { endOfDay } from "../text.ts";

export class SendDailyDigestUseCase {
	readonly #db: ModuleDb;
	readonly #identity: IdentityApi;
	readonly #email: EmailProvider;
	readonly #deliverNotifications: DeliverNotificationsUseCase;
	readonly #now: () => Date;

	constructor(deps: {
		db: ModuleDb;
		identity: IdentityApi;
		email: EmailProvider;
		deliverNotifications: DeliverNotificationsUseCase;
		now: () => Date;
	}) {
		this.#db = deps.db;
		this.#identity = deps.identity;
		this.#email = deps.email;
		this.#deliverNotifications = deps.deliverNotifications;
		this.#now = deps.now;
	}

	async execute(ctx: RequestContext): Promise<void> {
		await this.#queue(ctx);
		await this.#deliverNotifications.execute(ctx);
	}

	/** Uma vez por dia e pessoa. O conteúdo é montado só na hora do envio. */
	async #queue(ctx: RequestContext): Promise<void> {
		if (!this.#email.configured) return;
		const on = today(this.#now());
		const members = await this.#identity.listMembers(ctx);
		await this.#db.run(ctx, async ({ tx }) => {
			const userIds = members.map(({ userId }) => userId);
			const channelsOf = await loadChannels(
				new PreferenceRepository(tx),
				userIds,
			);
			const rows = userIds
				.filter((userId) => channelsOf(userId, "digest").email)
				.map((userId) => ({
					tenantId: ctx.tenantId,
					userId,
					channel: "email" as const,
					digestOn: on,
					nextAttemptAt: this.#now(),
					expiresAt: endOfDay(on),
				}));
			if (rows.length > 0) await new DeliveryRepository(tx).createMissing(rows);
		});
	}
}
