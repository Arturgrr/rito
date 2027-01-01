import type { Transaction } from "@rito/db";
import type { RequestContext } from "@rito/module-kit";
import { ClosureRepository } from "../../repositories/closure-repository.ts";
import {
	type AlertSubject,
	NotificationRepository,
} from "../../repositories/notification-repository.ts";

/** Mesmo formato sempre, para comparar como texto. */
export const instantState = (at: string) => new Date(at).toISOString();

/**
 * Uma pessoa resolveu o assunto em `at`. Só encerra o que aconteceu até ali: se o tribunal alterar a
 * publicação depois de tratada, esse aviso fica, mesmo que os eventos cheguem trocados.
 */
export async function closeSubject(
	tx: Transaction,
	ctx: RequestContext,
	subject: AlertSubject,
	at: string,
): Promise<void> {
	const closures = new ClosureRepository(tx);
	// Avisar e encerrar o mesmo assunto ao mesmo tempo viram uma fila; senão um não veria o outro.
	await closures.lockSubject(subject);
	await closures.save({
		tenantId: ctx.tenantId,
		subjectType: subject.type,
		subjectId: subject.id,
		closedAt: new Date(at),
	});
	await new NotificationRepository(tx).settleAbout(subject, {
		stateUntil: instantState(at),
	});
}

/** O assunto já tinha sido resolvido quando, ou depois que, o fato em `occurredAt` aconteceu. */
export async function wasClosed(
	tx: Transaction,
	subject: AlertSubject,
	occurredAt: string,
): Promise<boolean> {
	const closures = new ClosureRepository(tx);
	await closures.lockSubject(subject);
	return closures.wasClosedSince(subject, new Date(occurredAt));
}
