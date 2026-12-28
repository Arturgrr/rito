import type { DeadlineSummary } from "@rito/contracts";
import type { Transaction } from "@rito/db";
import { and, sql } from "drizzle-orm";
import { notifications } from "../persistence/schema.ts";
import { aboutSubject, settleAlerts } from "./alerts.ts";
import { deadlineBody } from "./messages.ts";
import { dateText } from "./text.ts";

/**
 * Deixa os avisos de um prazo pendente de acordo com o que ele é agora. Aviso com data antiga sai da lista
 * de não lidos, o envio pendente é cancelado e o texto passa a dizer a data atual, inclusive no histórico.
 */
export async function refreshDeadlineAlerts(
	tx: Transaction,
	deadline: DeadlineSummary,
): Promise<void> {
	const about = aboutSubject({ type: "deadline", id: deadline.id });
	const outdated = and(
		about,
		sql`${notifications.subjectState} is distinct from ${deadline.dueOn}`,
	);
	await settleAlerts(tx, outdated);
	const text = `A data deste prazo mudou. Agora vence em ${dateText(deadline.dueOn)}`;
	await tx
		.update(notifications)
		.set({
			title: text,
			outsideText: `${text}.`,
			// Sem data própria: se ela mudar de novo, este texto também é atualizado.
			subjectState: null,
		})
		.where(outdated);
	await tx
		.update(notifications)
		.set({ body: deadlineBody(deadline) })
		.where(about);
}
