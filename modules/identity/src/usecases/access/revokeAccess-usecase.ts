import type { ModuleDb } from "@rito/db";
import { AgentConnectionRepository } from "../../repositories/agent-connection-repository.ts";
import { UserRepository } from "../../repositories/user-repository.ts";
import { anonymousContext } from "../anonymous-context.ts";

/** Derruba quem entrou antes de a conta ficar mais protegida. A pessoa conecta o agente de novo. */
export class RevokeAccessUseCase {
	readonly #db: ModuleDb;

	constructor(deps: { db: ModuleDb }) {
		this.#db = deps.db;
	}

	async execute(userId: string, options: { sessions: boolean }): Promise<void> {
		await this.#db.run(anonymousContext(), async ({ tx }) => {
			await new AgentConnectionRepository(tx).revokeAll(userId);
			if (options.sessions) await new UserRepository(tx).removeSessions(userId);
		});
	}
}
