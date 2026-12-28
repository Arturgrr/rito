import type { ModuleDb } from "@rito/db";
import { assertHuman, notFound, type RequestContext } from "@rito/module-kit";
import { FileRepository } from "../../repositories/file-repository.ts";

/** Some da tela na hora; os bytes ficam mais 30 dias, até `purgeDeletedFiles`. */
export class DeleteFileUseCase {
	readonly #db: ModuleDb;
	readonly #now: () => Date;

	constructor(deps: { db: ModuleDb; now: () => Date }) {
		this.#db = deps.db;
		this.#now = deps.now;
	}

	async execute(ctx: RequestContext, id: string) {
		assertHuman(ctx, "file.delete");
		const { userId } = ctx.actor;
		await this.#db.run(ctx, async ({ tx, audit }) => {
			const deleted = await new FileRepository(tx).markDeleted(id, {
				at: this.#now(),
				byUserId: userId,
			});
			if (!deleted) throw notFound("Arquivo");
			await audit({
				action: "file.deleted",
				entityType: "file",
				entityId: id,
				summary: "Arquivo excluído.",
			});
		});
	}
}
