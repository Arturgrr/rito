import type { Member } from "@rito/contracts";
import type { Transaction } from "@rito/db";
import {
	type CivilDate,
	daysBetween,
	type RequestContext,
	today,
} from "@rito/module-kit";
import { NotificationRepository } from "../../repositories/notification-repository.ts";
import { OldArrivalRepository } from "../../repositories/old-arrival-repository.ts";
import { paths } from "../links.ts";
import type { OutsideChannels } from "../preferences/channels.ts";
import { oldNoticesText } from "./notice-texts.ts";
import { raiseAlerts } from "./raise-alerts.ts";

/**
 * Publicação que já chega antiga: a primeira consulta de uma OAB traz os últimos 90 dias, e a volta de uma
 * falha longa traz o que ficou para trás. Um aviso para cada uma esconderia o que é urgente, então todas
 * ficam num aviso só, com a quantidade. Lembrete de prazo que ainda vai vencer continua saindo sozinho.
 */
export const OLD_AFTER_DAYS = 5;

export const arrivedOld = (availableOn: CivilDate, occurredAt: string) =>
	daysBetween(availableOn, today(new Date(occurredAt))) > OLD_AFTER_DAYS;

/** Quem já leu o aviso recebe outro se chegar mais, mas no máximo um e-mail por dia. */
export async function addOldNotice(
	tx: Transaction,
	ctx: RequestContext,
	members: readonly Member[],
	notice: { id: string; availableOn: CivilDate; occurredAt: string },
	options: { available: OutsideChannels; now: Date },
): Promise<boolean> {
	const arrivals = new OldArrivalRepository(tx);
	const notifications = new NotificationRepository(tx);
	// Muitas chegam ao mesmo tempo; sem fila, cada uma contaria só a si mesma.
	await arrivals.lockGroup(ctx.tenantId);
	const arrivalId = await arrivals.add({
		tenantId: ctx.tenantId,
		subjectType: "notice",
		subjectId: notice.id,
		availableOn: notice.availableOn,
		arrivedOn: today(new Date(notice.occurredAt)),
	});
	if (!arrivalId) return false;

	const prefix = `old_notices:${today(options.now)}:`;
	const open = await notifications.listOpenOldNotices();
	const raisedToday = await notifications.findUsersWithKey(prefix);
	// O aviso de outro dia dá lugar a um novo, com a mesma contagem: assim ele volta ao topo da lista.
	const outdated = open.filter((item) => !item.dedupeKey.startsWith(prefix));
	if (outdated.length > 0) {
		await notifications.settle(outdated.map(({ id }) => id));
	}
	let queued = false;
	for (const member of members) {
		const mine = open.filter(({ userId }) => userId === member.userId);
		if (mine.some((item) => item.dedupeKey.startsWith(prefix))) continue;
		const since = mine[0]?.since ?? arrivalId;
		const waiting = await arrivals.summarizeNotices(since);
		if (!waiting) continue;
		const raised = await raiseAlerts(
			tx,
			ctx,
			[member],
			[
				{
					category: "notice",
					dedupeKey: `${prefix}${arrivalId}`,
					...oldNoticesText(waiting),
					path: paths.notices,
					subject: { type: "old_notices", id: since },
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
	const arrivals = new OldArrivalRepository(tx);
	await arrivals.lockGroup(ctx.tenantId);
	if (await arrivals.remove("notice", noticeId)) await refreshGroups(tx);
}

/** Prazo achado numa publicação antiga: o aviso agrupado já cobre a conferência dele. */
export async function addOldDeadline(
	tx: Transaction,
	ctx: RequestContext,
	deadline: { id: string; availableOn: CivilDate; occurredAt: string },
): Promise<void> {
	await new OldArrivalRepository(tx).add({
		tenantId: ctx.tenantId,
		subjectType: "deadline",
		subjectId: deadline.id,
		availableOn: deadline.availableOn,
		arrivedOn: today(new Date(deadline.occurredAt)),
	});
	// A rotina de lembretes ou outro evento pode ter avisado antes de este chegar.
	await new NotificationRepository(tx).settleAbout(
		{ type: "deadline", id: deadline.id },
		{ stages: ["proposed", "overdue"] },
	);
}

async function refreshGroups(tx: Transaction): Promise<void> {
	const arrivals = new OldArrivalRepository(tx);
	const notifications = new NotificationRepository(tx);
	for (const since of await notifications.listOpenOldNoticeStarts()) {
		const waiting = await arrivals.summarizeNotices(since);
		if (waiting) {
			await notifications.updateOpenOldNotices(since, oldNoticesText(waiting));
		} else {
			await notifications.settleOpenOldNotices(since);
		}
	}
}
