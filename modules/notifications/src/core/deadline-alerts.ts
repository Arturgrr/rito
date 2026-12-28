import type { DeadlineSummary } from "@rito/contracts";
import type { Transaction } from "@rito/db";
import type { CivilDate } from "@rito/module-kit";
import { and, sql } from "drizzle-orm";
import { notifications } from "../database/schema/index.ts";
import { aboutSubject, settleAlerts } from "./alerts.ts";
import { deadlineBody, deadlineMovedText, deadlineState } from "./messages.ts";

/**
 * Deixa os avisos de um prazo pendente de acordo com o que ele é agora. Aviso com data antiga sai da lista
 * de não lidos, o envio pendente é cancelado e o texto passa a dizer a data atual, inclusive no histórico.
 */
export async function refreshDeadlineAlerts(
	tx: Transaction,
	deadline: DeadlineSummary,
	on: CivilDate,
): Promise<void> {
	const about = aboutSubject({ type: "deadline", id: deadline.id });
	const outdated = and(
		about,
		sql`${notifications.subjectState} is distinct from ${deadlineState(deadline)}`,
	);
	await settleAlerts(tx, outdated);
	await tx
		.update(notifications)
		.set({
			...deadlineMovedText(deadline, on),
			// Sem data própria: se ela mudar de novo, este texto também é atualizado.
			subjectState: null,
		})
		.where(outdated);
	await tx
		.update(notifications)
		.set({ body: deadlineBody(deadline) })
		.where(about);
}
