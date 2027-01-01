import { type CasesApi, movementsAdded } from "@rito/contracts";
import type { UnitOfWork } from "@rito/db";
import { type RequestContext, today } from "@rito/module-kit";
import { MovementRepository } from "../../repositories/movement-repository.ts";
import { ProceedingRepository } from "../../repositories/proceeding-repository.ts";
import { lockProceeding } from "../proceedings/proceeding-rules.ts";

export type MovementBatch = Parameters<CasesApi["appendMovements"]>[1];

/** Grava na transação de quem chama e avisa os outros módulos uma vez só, se houver novidade. */
export async function storeMovements(
	ctx: RequestContext,
	{ tx, publish }: UnitOfWork,
	input: MovementBatch,
): Promise<{ added: number }> {
	// Uma gravação por processo de cada vez: dois lotes iguais em ordem diferente travariam um ao outro.
	const proceeding = await lockProceeding(
		new ProceedingRepository(tx, ctx),
		input.proceedingId,
	);
	const added = await new MovementRepository(tx).addNew(
		input.movements.map((item) => ({
			tenantId: ctx.tenantId,
			proceedingId: proceeding.id,
			source: input.source,
			externalId: item.externalId,
			occurredAt: new Date(item.occurredAt),
			code: item.code,
			title: storable(item.title),
			detail: item.detail && storable(item.detail),
		})),
	);

	const [first, ...rest] = added;
	if (!first) return { added: 0 };
	const latest = rest.reduce(
		(newest, item) => (item.occurredAt > newest.occurredAt ? item : newest),
		first,
	);
	await publish(movementsAdded, {
		proceedingId: proceeding.id,
		caseId: proceeding.caseId,
		cnjNumber: proceeding.cnjNumber,
		source: input.source,
		count: added.length,
		latestTitle: latest.title,
		latestOn: today(latest.occurredAt),
	});
	return { added: added.length };
}

/** O PostgreSQL recusa o caractere nulo, e um texto assim faria perder o lote inteiro de andamentos. */
const storable = (text: string) => text.replaceAll("\0", "");
