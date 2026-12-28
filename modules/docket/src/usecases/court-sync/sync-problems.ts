import type { UnitOfWork } from "@rito/db";
import type { RequestContext } from "@rito/module-kit";
import type { AutomaticSource } from "../../repositories/sync-cursor-repository.ts";
import {
	type ProblemKind,
	SyncProblemRepository,
} from "../../repositories/sync-problem-repository.ts";
import type { ItemToCheck } from "./unreadable.ts";

/**
 * Guarda o que uma pessoa precisa conferir. O que já foi conferido só reabre se o conteúdo mudar. Devolve
 * quantos destes itens continuam abertos.
 */
export async function recordProblems(
	ctx: RequestContext,
	{ tx }: UnitOfWork,
	source: AutomaticSource,
	kind: ProblemKind,
	items: readonly ItemToCheck[],
	foundAt: Date,
): Promise<number> {
	const problems = new SyncProblemRepository(tx);
	let open = 0;
	for (const item of items) {
		await problems.save({
			...item,
			kind,
			tenantId: ctx.tenantId,
			source,
			foundAt,
		});
		if (await problems.isOpen(source, kind, item.externalKey)) open += 1;
	}
	return open;
}

/** O motivo da pendência acabou. */
export async function closeProblems(
	{ tx }: UnitOfWork,
	source: AutomaticSource,
	kind: ProblemKind,
	externalKeys: readonly string[],
	at: Date,
): Promise<void> {
	if (externalKeys.length === 0) return;
	const problems = new SyncProblemRepository(tx);
	// A que tinha sumido voltou. Se sumir de novo, é outra pendência.
	if (kind === "missing") await problems.delete(source, kind, externalKeys);
	else await problems.close(source, kind, externalKeys, at);
}
