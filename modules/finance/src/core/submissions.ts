import { createHash } from "node:crypto";
import type { UnitOfWork } from "@rito/db";
import { AppError, type RequestContext } from "@rito/module-kit";
import { eq } from "drizzle-orm";
import { submissions } from "../database/schema/index.ts";

export interface Submission {
	/** Gerada pela tela a cada formulário: reenviar o mesmo não grava duas vezes. */
	idempotencyKey: string;
}

/**
 * Roda `create` uma vez por chave e devolve o id do registro, o mesmo em todo reenvio. Dois envios ao
 * mesmo tempo se encontram na restrição única: o segundo espera o primeiro terminar. Se o primeiro
 * falhar, a transação desfaz a chave junto e dá para tentar de novo.
 */
export async function submitOnce(
	{ tx }: UnitOfWork,
	ctx: RequestContext,
	action: string,
	request: Submission,
	create: (id: string) => Promise<void>,
): Promise<string> {
	const { idempotencyKey, ...data } = request;
	// Só o resumo: o conteúdo tem texto livre e já fica no próprio registro.
	const fingerprint = createHash("sha256")
		.update(JSON.stringify([action, data]))
		.digest("hex");
	const [claimed] = await tx
		.insert(submissions)
		.values({ tenantId: ctx.tenantId, idempotencyKey, fingerprint })
		.onConflictDoNothing({
			target: [submissions.tenantId, submissions.idempotencyKey],
		})
		.returning({ entityId: submissions.entityId });
	if (claimed) {
		await create(claimed.entityId);
		return claimed.entityId;
	}
	const [earlier] = await tx
		.select()
		.from(submissions)
		.where(eq(submissions.idempotencyKey, idempotencyKey));
	if (earlier?.fingerprint === fingerprint) return earlier.entityId;
	throw new AppError(
		"conflict",
		"Este envio já registrou outra coisa. Atualize a tela antes de lançar de novo.",
	);
}
