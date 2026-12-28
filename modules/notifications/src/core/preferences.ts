import type { ModuleDb, Transaction } from "@rito/db";
import { AppError, assertHuman, type RequestContext } from "@rito/module-kit";
import { eq, inArray } from "drizzle-orm";
import {
	PREFERENCE_CATEGORIES,
	type PreferenceCategory,
	preferences,
} from "../database/schema/index.ts";

export interface Channels {
	inApp: boolean;
	email: boolean;
	push: boolean;
}
export interface PreferenceView extends Channels {
	category: PreferenceCategory;
	/** O aviso na tela não pode ser desligado: perder um destes causa dano. */
	inAppLocked: boolean;
}

const EVERYWHERE = { inApp: true, email: true, push: true };
const ONLY_IN_APP = { inApp: true, email: false, push: false };
const DEFAULTS: Record<PreferenceCategory, Channels> = {
	deadline: EVERYWHERE,
	notice: EVERYWHERE,
	court_sync: EVERYWHERE,
	appointment: EVERYWHERE,
	document: ONLY_IN_APP,
	movement: ONLY_IN_APP,
	system: ONLY_IN_APP,
	digest: { inApp: false, email: true, push: false },
};
const LOCKED: ReadonlySet<PreferenceCategory> = new Set([
	"deadline",
	"notice",
	"court_sync",
	"appointment",
	"system",
]);

export type ChannelLookup = (
	userId: string,
	category: PreferenceCategory,
) => Channels;

/** Preferências de várias pessoas de uma vez; quem nunca mexeu fica com o padrão. */
export async function loadChannels(
	tx: Transaction,
	userIds: readonly string[],
): Promise<ChannelLookup> {
	const rows =
		userIds.length === 0
			? []
			: await tx
					.select()
					.from(preferences)
					.where(inArray(preferences.userId, [...userIds]));
	const saved = new Map(
		rows.map((row) => [`${row.userId} ${row.category}`, row]),
	);
	return (userId, category) => {
		const { inApp, email, push } =
			saved.get(`${userId} ${category}`) ?? DEFAULTS[category];
		return { inApp: inApp || LOCKED.has(category), email, push };
	};
}

export function createPreferenceService(db: ModuleDb) {
	return {
		async list(ctx: RequestContext): Promise<PreferenceView[]> {
			assertHuman(ctx, "notification_preference.list");
			const { userId } = ctx.actor;
			const rows = await db.run(ctx, ({ tx }) =>
				tx.select().from(preferences).where(eq(preferences.userId, userId)),
			);
			return PREFERENCE_CATEGORIES.map((category) => {
				const { inApp, email, push } =
					rows.find((row) => row.category === category) ?? DEFAULTS[category];
				return {
					category,
					inApp: inApp || LOCKED.has(category),
					email,
					push,
					inAppLocked: LOCKED.has(category),
				};
			});
		},

		async update(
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
			await db.run(ctx, async ({ tx, audit }) => {
				await tx
					.insert(preferences)
					.values({ tenantId: ctx.tenantId, userId, category, ...channels })
					.onConflictDoUpdate({
						target: [
							preferences.tenantId,
							preferences.userId,
							preferences.category,
						],
						set: { ...channels, updatedAt: new Date() },
					});
				await audit({
					action: "notification_preference.updated",
					entityType: "notification_preference",
					entityId: null,
					summary: "Preferência de avisos alterada.",
				});
			});
		},
	};
}
