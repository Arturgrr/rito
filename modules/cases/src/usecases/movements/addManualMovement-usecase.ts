import { randomUUID } from "node:crypto";
import type { Movement } from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import { assertHuman, type RequestContext } from "@rito/module-kit";
import { ProceedingRepository } from "../../repositories/proceeding-repository.ts";
import { formatCnj } from "../proceedings/cnj.ts";
import { lockProceeding } from "../proceedings/proceeding-rules.ts";
import { storeMovements } from "./store-movements.ts";

/** Andamento que a pessoa viu fora do Rito e quer deixar no histórico. */
export class AddManualMovementUseCase {
	readonly #db: ModuleDb;

	constructor(deps: { db: ModuleDb }) {
		this.#db = deps.db;
	}

	async execute(
		ctx: RequestContext,
		proceedingId: string,
		data: Pick<Movement, "occurredAt" | "title" | "detail">,
	): Promise<void> {
		assertHuman(ctx, "movement.create");
		await this.#db.run(ctx, async (uow) => {
			const { cnjNumber } = await lockProceeding(
				new ProceedingRepository(uow.tx, ctx),
				proceedingId,
			);
			await storeMovements(ctx, uow, {
				proceedingId,
				source: "manual",
				movements: [{ ...data, externalId: randomUUID(), code: null }],
			});
			await uow.audit({
				action: "movement.created",
				entityType: "proceeding",
				entityId: proceedingId,
				summary: `Andamento incluído à mão no processo ${formatCnj(cnjNumber)}.`,
			});
		});
	}
}
