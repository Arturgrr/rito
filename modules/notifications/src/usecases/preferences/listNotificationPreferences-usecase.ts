import type { ModuleDb } from "@rito/db";
import { assertHuman, type RequestContext } from "@rito/module-kit";
import {
	PREFERENCE_CATEGORIES,
	type PreferenceCategory,
	PreferenceRepository,
} from "../../repositories/preference-repository.ts";
import { type Channels, LOCKED, loadChannels } from "./channels.ts";

export interface PreferenceView extends Channels {
	category: PreferenceCategory;
	/** O aviso na tela não pode ser desligado: perder um destes causa dano. */
	inAppLocked: boolean;
}

export class ListNotificationPreferencesUseCase {
	readonly #db: ModuleDb;

	constructor(deps: { db: ModuleDb }) {
		this.#db = deps.db;
	}

	async execute(ctx: RequestContext): Promise<PreferenceView[]> {
		assertHuman(ctx, "notification_preference.list");
		const { userId } = ctx.actor;
		const channelsOf = await this.#db.run(ctx, ({ tx }) =>
			loadChannels(new PreferenceRepository(tx), [userId]),
		);
		return PREFERENCE_CATEGORIES.map((category) => ({
			category,
			...channelsOf(userId, category),
			inAppLocked: LOCKED.has(category),
		}));
	}
}
