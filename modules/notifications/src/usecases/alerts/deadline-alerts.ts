import type { DeadlineSummary, DeadlinesApi } from "@rito/contracts";
import type { Transaction } from "@rito/db";
import type { CivilDate, RequestContext } from "@rito/module-kit";
import { NotificationRepository } from "../../repositories/notification-repository.ts";
import {
	deadlineBody,
	deadlineMovedText,
	deadlineState,
	isReading,
} from "./deadline-texts.ts";

/**
 * Deixa os avisos de um prazo pendente de acordo com o que ele é agora. Aviso com data antiga sai da lista
 * de não lidos, o envio pendente é cancelado e o texto passa a dizer a data atual, inclusive no histórico.
 */
export async function refreshDeadlineAlerts(
	tx: Transaction,
	deadline: DeadlineSummary,
	on: CivilDate,
): Promise<void> {
	const notifications = new NotificationRepository(tx);
	const subject = { type: "deadline", id: deadline.id } as const;
	const state = deadlineState(deadline);
	await notifications.settleAbout(subject, { exceptState: state });
	await notifications.rewriteOutdated(
		subject,
		state,
		deadlineMovedText(deadline, on),
	);
	await notifications.updateTexts(subject, { body: deadlineBody(deadline) });
}

/** Como o prazo está agora, ou nulo se não está mais pendente. */
export async function findPendingDeadline(
	deadlines: DeadlinesApi,
	ctx: RequestContext,
	id: string,
	until: CivilDate,
): Promise<DeadlineSummary | null> {
	const pending = await deadlines.listPending(ctx, { until });
	return pending.find((item) => item.id === id) ?? null;
}

/** A publicação sem prazo claro já tem o aviso dela; o item "para ler" não ganha outro. */
export const isNoticeToRead = (
	deadline: DeadlineSummary,
	{ noticeAvailableOn }: { noticeAvailableOn: CivilDate | null },
) => isReading(deadline) && noticeAvailableOn !== null;
