import type { Member } from "@rito/contracts";
import type { Transaction } from "@rito/db";
import type { RequestContext } from "@rito/module-kit";
import { DeliveryRepository } from "../../repositories/delivery-repository.ts";
import {
	type AlertCategory,
	type AlertSubject,
	NotificationRepository,
} from "../../repositories/notification-repository.ts";
import { PreferenceRepository } from "../../repositories/preference-repository.ts";
import { PushSubscriptionRepository } from "../../repositories/push-subscription-repository.ts";
import { loadChannels, type OutsideChannels } from "../preferences/channels.ts";

export interface Alert {
	category: AlertCategory;
	/** O mesmo aviso com a mesma chave nunca se repete para a mesma pessoa. */
	dedupeKey: string;
	title: string;
	body: string | null;
	/**
	 * O texto que sai do Rito: só tipo e data. Este módulo não sabe quais casos são sigilosos, então nenhum
	 * título, nome, número de processo ou local vai para e-mail ou push.
	 */
	outsideText: string;
	path: string;
	subject: AlertSubject & { state?: string };
	needsRecheck?: boolean;
	/** Nunca sai por e-mail nem push, mesmo que a pessoa receba esta categoria por eles. */
	inAppOnly?: boolean;
	/** Depois disso não vale mais enviar por e-mail ou push. */
	expiresAt?: Date;
}

/** Grava os avisos e a fila de envio. Devolve se há algo novo para enviar. */
export async function raiseAlerts(
	tx: Transaction,
	ctx: RequestContext,
	members: readonly Pick<Member, "userId">[],
	alerts: readonly Alert[],
	options: { available: OutsideChannels; now: Date },
): Promise<boolean> {
	const { available, now } = options;
	if (members.length === 0 || alerts.length === 0) return false;
	const userIds = members.map((member) => member.userId);
	const channelsOf = await loadChannels(new PreferenceRepository(tx), userIds);
	const created = await new NotificationRepository(tx).createMissing(
		alerts.flatMap((alert) =>
			userIds.map((userId) => ({
				tenantId: ctx.tenantId,
				userId,
				category: alert.category,
				title: alert.title,
				body: alert.body,
				outsideText: alert.outsideText,
				path: alert.path,
				subjectType: alert.subject.type,
				subjectId: alert.subject.id,
				subjectState: alert.subject.state ?? null,
				needsRecheck: alert.needsRecheck ?? false,
				dedupeKey: alert.dedupeKey,
				inApp: alert.inAppOnly || channelsOf(userId, alert.category).inApp,
			})),
		),
	);
	if (created.length === 0) return false;

	const withDevice = available.push
		? await new PushSubscriptionRepository(tx).findUsersWithDevice(userIds)
		: new Set<string>();
	const expiry = new Map(
		alerts.map((alert) => [alert.dedupeKey, alert.expiresAt ?? null]),
	);
	const kept = new Set(
		alerts.filter((alert) => alert.inAppOnly).map((alert) => alert.dedupeKey),
	);
	const queue = created.flatMap((row) => {
		if (kept.has(row.dedupeKey)) return [];
		const wanted = channelsOf(row.userId, row.category);
		const delivery = {
			tenantId: ctx.tenantId,
			userId: row.userId,
			notificationId: row.id,
			nextAttemptAt: now,
			expiresAt: expiry.get(row.dedupeKey) ?? null,
		};
		return [
			...(available.email && wanted.email
				? [{ ...delivery, channel: "email" as const }]
				: []),
			...(wanted.push && withDevice.has(row.userId)
				? [{ ...delivery, channel: "push" as const }]
				: []),
		];
	});
	if (queue.length === 0) return false;
	await new DeliveryRepository(tx).create(queue);
	return true;
}
