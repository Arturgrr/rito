import type { ModuleDb } from "@rito/db";
import { assertNotAgent, type RequestContext } from "@rito/module-kit";
import { ClientRepository } from "../../repositories/client-repository.ts";
import { loadClientDetail } from "./client-rules.ts";

/** Traz o documento completo: só para a tela de detalhe. */
export class GetClientUseCase {
	readonly #db: ModuleDb;

	constructor(deps: { db: ModuleDb }) {
		this.#db = deps.db;
	}

	async execute(ctx: RequestContext, id: string) {
		assertNotAgent(ctx, "client.read");
		return this.#db.run(ctx, ({ tx }) =>
			loadClientDetail(new ClientRepository(tx), id),
		);
	}
}
