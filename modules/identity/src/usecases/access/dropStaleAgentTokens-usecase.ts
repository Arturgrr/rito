import type { ModuleDb } from "@rito/db";
import { AgentConnectionRepository } from "../../repositories/agent-connection-repository.ts";
import { anonymousContext } from "../anonymous-context.ts";

/** A pessoa autorizou um agente de novo: o que sobrou da conexão anterior deixa de valer. */
export class DropStaleAgentTokensUseCase {
	readonly #db: ModuleDb;

	constructor(deps: { db: ModuleDb }) {
		this.#db = deps.db;
	}

	async execute(userId: string): Promise<void> {
		await this.#db.run(anonymousContext(), ({ tx }) =>
			new AgentConnectionRepository(tx).removeStaleTokens(userId),
		);
	}
}
