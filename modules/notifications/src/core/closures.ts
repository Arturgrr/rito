import type { Transaction } from "@rito/db";
import type { RequestContext } from "@rito/module-kit";
import { and, eq, gte, lte, sql } from "drizzle-orm";
import { closures, notifications } from "../database/schema/index.ts";
import { type Alert, aboutSubject, settleAlerts } from "./alerts.ts";

type Subject = Pick<Alert["subject"], "type" | "id">;

/** Mesmo formato sempre, para comparar como texto. */
export const instantState = (at: string) => new Date(at).toISOString();

/** Avisar e encerrar o mesmo assunto ao mesmo tempo viram uma fila; senão um não veria o outro. */
async function lockSubject(tx: Transaction, { type, id }: Subject) {
	await tx.execute(
		sql`select pg_advisory_xact_lock(hashtextextended(${`notifications.subject:${type}:${id}`}, 0))`,
	);
}

/**
 * Uma pessoa resolveu o assunto em `at`. Só encerra o que aconteceu até ali: se o tribunal alterar a
 * publicação depois de tratada, esse aviso fica, mesmo que os eventos cheguem trocados.
 */
export async function closeSubject(
	tx: Transaction,
	ctx: RequestContext,
	subject: Subject,
	at: string,
): Promise<void> {
	await lockSubject(tx, subject);
	const closedAt = new Date(at);
	await tx
		.insert(closures)
		.values({
			tenantId: ctx.tenantId,
			subjectType: subject.type,
			subjectId: subject.id,
			closedAt,
		})
		.onConflictDoUpdate({
			target: [closures.tenantId, closures.subjectType, closures.subjectId],
			set: {
				closedAt: sql`greatest(${closures.closedAt}, excluded.closed_at)`,
				updatedAt: new Date(),
			},
		});
	await settleAlerts(
		tx,
		and(
			aboutSubject(subject),
			lte(notifications.subjectState, instantState(at)),
		),
	);
}

/** O assunto já tinha sido resolvido quando, ou depois que, o fato em `occurredAt` aconteceu. */
export async function wasClosed(
	tx: Transaction,
	subject: Subject,
	occurredAt: string,
): Promise<boolean> {
	await lockSubject(tx, subject);
	const found = await tx
		.select({ id: closures.id })
		.from(closures)
		.where(
			and(
				eq(closures.subjectType, subject.type),
				eq(closures.subjectId, subject.id),
				gte(closures.closedAt, new Date(occurredAt)),
			),
		);
	return found.length > 0;
}
