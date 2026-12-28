import type { ModuleDb } from "@rito/db";
import { AppError, assertHuman, type RequestContext } from "@rito/module-kit";
import {
	type PreferenceCategory,
	PreferenceRepository,
} from "../../repositories/preference-repository.ts";
import { type Channels, LOCKED } from "./channels.ts";

export class UpdateNotificationPreferenceUseCase {
	readonly #db: ModuleDb;

	constructor(deps: { db: ModuleDb }) {
		this.#db = deps.db;
	}

	async execute(
		ctx: RequestContext,
		category: PreferenceCategory,
		channels: Channels,
	): Promise<void> {
		assertHuman(ctx, "notification_preference.update");
		const { userId } = ctx.actor;
		if (LOCKED.has(category) && !channels.inApp) {
			throw new AppError(
				"unprocessable",
				"Este aviso não pode ser desligado na tela do Rito. Você pode desligar o e-mail e o push.",
			);
		}
		if (category === "digest" && (channels.inApp || channels.push)) {
			throw new AppError(
				"unprocessable",
				"O resumo da manhã só sai por e-mail.",
			);
		}
		await this.#db.run(ctx, async ({ tx, audit }) => {
			await new PreferenceRepository(tx).save({
				tenantId: ctx.tenantId,
				userId,
				category,
				...channels,
			});
			await audit({
				action: "notification_preference.updated",
				entityType: "notification_preference",
				entityId: null,
				summary: "Preferência de avisos alterada.",
			});
		});
	}
}
