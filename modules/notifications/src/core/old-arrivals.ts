import type { Member } from "@rito/contracts";
import type { Transaction, UnitOfWork } from "@rito/db";
import {
	type CivilDate,
	daysBetween,
	type RequestContext,
	today,
} from "@rito/module-kit";
import {
	and,
	count,
	eq,
	gte,
	inArray,
	isNull,
	like,
	max,
	min,
	or,
	sql,
} from "drizzle-orm";
import { notifications, oldArrivals } from "../database/schema/index.ts";
import {
	aboutSubject,
	isUnsettled,
	type OutsideChannels,
	raiseAlerts,
	settleAlerts,
} from "./alerts.ts";
import { paths } from "./links.ts";
import { type OldNotices, oldNoticesText } from "./messages.ts";

/**
 * Publicação que já chega antiga: a primeira consulta de uma OAB traz os últimos 90 dias, e a volta de uma
 * falha longa traz o que ficou para trás. Um aviso para cada uma esconderia o que é urgente, então todas
 * ficam num aviso só, com a quantidade. Lembrete de prazo que ainda vai vencer continua saindo sozinho.
 */
export const OLD_AFTER_DAYS = 5;

const GROUP = "old_notices";

export const arrivedOld = (availableOn: CivilDate, occurredAt: string) =>
	daysBetween(availableOn, today(new Date(occurredAt))) > OLD_AFTER_DAYS;

const openGroups = and(
	eq(notifications.subjectType, GROUP),
	isUnsettled,
	isNull(notifications.readAt),
);

/** Publicações antigas que ninguém tratou ainda, a partir de uma chegada ou todas. */
export async function waitingOldNotices(
	tx: Transaction,
	since?: string,
): Promise<OldNotices | null> {
	const [found] = await tx
		.select({
			count: count(),
			from: min(oldArrivals.availableOn),
			to: max(oldArrivals.availableOn),
		})
		.from(oldArrivals)
		.where(
			and(
				eq(oldArrivals.subjectType, "notice"),
				since ? gte(oldArrivals.id, since) : undefined,
			),
		);
	return found?.from && found.to
		? { count: found.count, from: found.from, to: found.to }
		: null;
}

/** Quem já leu o aviso recebe outro se chegar mais, mas no máximo um e-mail por dia. */
export async function addOldNotice(
	uow: Pick<UnitOfWork, "tx">,
	ctx: RequestContext,
	members: readonly Member[],
	notice: { id: string; availableOn: CivilDate; occurredAt: string },
	options: { available: OutsideChannels; now: Date },
): Promise<boolean> {
	const { tx } = uow;
	await lockGroup(tx, ctx);
	const [arrival] = await tx
		.insert(oldArrivals)
		.values({
			tenantId: ctx.tenantId,
			subjectType: "notice",
			subjectId: notice.id,
			availableOn: notice.availableOn,
			arrivedOn: today(new Date(notice.occurredAt)),
		})
		.onConflictDoNothing()
		.returning({ id: oldArrivals.id });
	if (!arrival) return false;

	const prefix = `${GROUP}:${today(options.now)}:`;
	const open = await tx
		.select({
			id: notifications.id,
			userId: notifications.userId,
			since: notifications.subjectId,
			dedupeKey: notifications.dedupeKey,
		})
		.from(notifications)
		.where(openGroups);
	const raisedToday = new Set(
		(
			await tx
				.selectDistinct({ userId: notifications.userId })
				.from(notifications)
				.where(like(notifications.dedupeKey, `${prefix}%`))
		).map(({ userId }) => userId),
	);
	// O aviso de outro dia dá lugar a um novo, com a mesma contagem: assim ele volta ao topo da lista.
	const outdated = open.filter((item) => !item.dedupeKey.startsWith(prefix));
	if (outdated.length > 0) {
		await settleAlerts(
			tx,
			inArray(
				notifications.id,
				outdated.map(({ id }) => id),
			),
		);
	}
	let queued = false;
	for (const member of members) {
		const mine = open.filter(({ userId }) => userId === member.userId);
		if (mine.some((item) => item.dedupeKey.startsWith(prefix))) continue;
		const since = mine[0]?.since ?? arrival.id;
		const waiting = await waitingOldNotices(tx, since);
		if (!waiting) continue;
		const raised = await raiseAlerts(
			uow,
			ctx,
			[member],
			[
				{
					category: "notice",
					dedupeKey: `${prefix}${arrival.id}`,
					...oldNoticesText(waiting),
					path: paths.notices,
					subject: { type: GROUP, id: since },
					inAppOnly: raisedToday.has(member.userId),
				},
			],
			options,
		);
		queued ||= raised;
	}
	await refreshGroups(tx);
	return queued;
}

/** Uma pessoa tratou a publicação: a quantidade diminui, e sem nenhuma o aviso se encerra. */
export async function removeOldNotice(
	tx: Transaction,
	ctx: RequestContext,
	noticeId: string,
): Promise<void> {
	await lockGroup(tx, ctx);
	const removed = await tx
		.delete(oldArrivals)
		.where(isArrival("notice", noticeId))
		.returning({ id: oldArrivals.id });
	if (removed.length > 0) await refreshGroups(tx);
}

/** Prazo achado numa publicação antiga: o aviso agrupado já cobre a conferência dele. */
export async function addOldDeadline(
	tx: Transaction,
	ctx: RequestContext,
	deadline: { id: string; availableOn: CivilDate; occurredAt: string },
): Promise<void> {
	await tx
		.insert(oldArrivals)
		.values({
			tenantId: ctx.tenantId,
			subjectType: "deadline",
			subjectId: deadline.id,
			availableOn: deadline.availableOn,
			arrivedOn: today(new Date(deadline.occurredAt)),
		})
		.onConflictDoNothing();
	// A rotina de lembretes ou outro evento pode ter avisado antes de este chegar.
	await settleAlerts(
		tx,
		and(
			aboutSubject({ type: "deadline", id: deadline.id }),
			or(
				like(notifications.dedupeKey, "%:proposed"),
				like(notifications.dedupeKey, "%:overdue"),
			),
		),
	);
}

export async function isOldDeadline(
	tx: Transaction,
	id: string,
): Promise<boolean> {
	return (await tx.$count(oldArrivals, isArrival("deadline", id))) > 0;
}

export async function removeOldDeadline(
	tx: Transaction,
	id: string,
): Promise<void> {
	await tx.delete(oldArrivals).where(isArrival("deadline", id));
}

/** Dia em que cada prazo de publicação antiga entrou no Rito. */
export async function oldDeadlineArrivals(
	tx: Transaction,
): Promise<Map<string, CivilDate>> {
	const rows = await tx
		.select({ id: oldArrivals.subjectId, arrivedOn: oldArrivals.arrivedOn })
		.from(oldArrivals)
		.where(eq(oldArrivals.subjectType, "deadline"));
	return new Map(rows.map(({ id, arrivedOn }) => [id, arrivedOn]));
}

const isArrival = (type: "notice" | "deadline", id: string) =>
	and(eq(oldArrivals.subjectType, type), eq(oldArrivals.subjectId, id));

async function refreshGroups(tx: Transaction): Promise<void> {
	const groups = await tx
		.selectDistinct({ since: notifications.subjectId })
		.from(notifications)
		.where(openGroups);
	for (const { since } of groups) {
		const which = and(openGroups, eq(notifications.subjectId, since));
		const waiting = await waitingOldNotices(tx, since);
		if (waiting) {
			await tx.update(notifications).set(oldNoticesText(waiting)).where(which);
		} else {
			await settleAlerts(tx, which);
		}
	}
}

/** Muitas chegam ao mesmo tempo; sem fila, cada uma contaria só a si mesma. */
async function lockGroup(tx: Transaction, ctx: RequestContext) {
	await tx.execute(
		sql`select pg_advisory_xact_lock(hashtextextended(${`notifications.${GROUP}:${ctx.tenantId}`}, 0))`,
	);
}
