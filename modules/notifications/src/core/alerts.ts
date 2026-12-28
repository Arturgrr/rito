import type { Member } from "@rito/contracts";
import type { Transaction, UnitOfWork } from "@rito/db";
import type { RequestContext } from "@rito/module-kit";
import {
	and,
	eq,
	inArray,
	isNotNull,
	notLike,
	type SQL,
	sql,
} from "drizzle-orm";
import {
	type AlertCategory,
	deliveries,
	notifications,
	pushSubscriptions,
	type SUBJECT_TYPES,
} from "../database/schema/index.ts";
import { loadChannels } from "./preferences.ts";

export interface Alert {
	category: AlertCategory;
	/** O mesmo aviso com a mesma chave nunca se repete para a mesma pessoa. */
	dedupeKey: string;
	title: string;
	body: string | null;
	outsideText: string;
	path: string;
	subject: {
		type: (typeof SUBJECT_TYPES)[number];
		id: string;
		state?: string;
	};
	needsRecheck?: boolean;
	/** Nunca sai por e-mail nem push, mesmo que a pessoa receba esta categoria por eles. */
	inAppOnly?: boolean;
	/** Depois disso não vale mais enviar por e-mail ou push. */
	expiresAt?: Date;
}

export interface OutsideChannels {
	email: boolean;
	push: boolean;
}

/** Grava os avisos e a fila de envio. Devolve se há algo novo para enviar. */
export async function raiseAlerts(
	{ tx }: Pick<UnitOfWork, "tx">,
	ctx: RequestContext,
	members: readonly Pick<Member, "userId">[],
	alerts: readonly Alert[],
	options: { available: OutsideChannels; now: Date },
): Promise<boolean> {
	const { available, now } = options;
	if (members.length === 0 || alerts.length === 0) return false;
	const userIds = members.map((member) => member.userId);
	const channelsOf = await loadChannels(tx, userIds);
	const created = await tx
		.insert(notifications)
		.values(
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
		)
		.onConflictDoNothing()
		.returning({
			id: notifications.id,
			userId: notifications.userId,
			category: notifications.category,
			dedupeKey: notifications.dedupeKey,
		});
	if (created.length === 0) return false;

	const withDevice = available.push
		? await usersWithDevice(tx, userIds)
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
	await tx.insert(deliveries).values(queue);
	return true;
}

const SETTLED = "%:settled:%";
export const isUnsettled = notLike(notifications.dedupeKey, SETTLED);

/**
 * O assunto se resolveu ou mudou: tira da lista de não lidos e desiste do que ainda não saiu. Também libera
 * a chave: prazo dispensado e reaberto no mesmo dia precisa avisar de novo.
 */
export async function settleAlerts(
	tx: Transaction,
	which: SQL | undefined,
): Promise<void> {
	const settled = await tx
		.update(notifications)
		.set({
			readAt: sql`coalesce(${notifications.readAt}, now())`,
			dedupeKey: sql`${notifications.dedupeKey} || ':settled:' || ${notifications.id}`,
		})
		.where(and(isUnsettled, which))
		.returning({ id: notifications.id });
	if (settled.length === 0) return;
	await tx
		.update(deliveries)
		.set({ status: "cancelled", nextAttemptAt: null })
		.where(
			and(
				inArray(
					deliveries.notificationId,
					settled.map(({ id }) => id),
				),
				inArray(deliveries.status, ["pending", "failed"]),
				// Falha definitiva continua visível como falha.
				isNotNull(deliveries.nextAttemptAt),
			),
		);
}

export const aboutSubject = (subject: Pick<Alert["subject"], "type" | "id">) =>
	and(
		eq(notifications.subjectType, subject.type),
		eq(notifications.subjectId, subject.id),
	);

async function usersWithDevice(tx: Transaction, userIds: string[]) {
	const rows = await tx
		.selectDistinct({ userId: pushSubscriptions.userId })
		.from(pushSubscriptions)
		.where(inArray(pushSubscriptions.userId, userIds));
	return new Set(rows.map((row) => row.userId));
}
