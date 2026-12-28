import type { ModuleDb } from "@rito/db";
import { assertHuman, notFound, type RequestContext } from "@rito/module-kit";
import type { Clock } from "../../providers/clock-provider.ts";
import { SyncProblemRepository } from "../../repositories/sync-problem-repository.ts";
import { sourceLabel } from "./sync-status.ts";

export class ResolveCourtSyncProblemUseCase {
	readonly #db: ModuleDb;
	readonly #clock: Clock;

	constructor(deps: { db: ModuleDb; clock: Clock }) {
		this.#db = deps.db;
		this.#clock = deps.clock;
	}

	async execute(ctx: RequestContext, id: string): Promise<void> {
		assertHuman(ctx, "sync_problem.resolve");
		const { userId } = ctx.actor;
		await this.#db.run(ctx, async ({ tx, audit }) => {
			const row = await new SyncProblemRepository(tx).resolve(id, {
				at: this.#clock.now(),
				userId,
			});
			if (!row) throw notFound("Registro pendente");
			await audit({
				action: "sync_problem.resolved",
				entityType: "sync_problem",
				entityId: id,
				summary: `Pendência do ${sourceLabel(row.source)} foi conferida por uma pessoa.`,
			});
		});
	}
}
