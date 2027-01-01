import type { ModuleDb } from "@rito/db";
import { assertHuman, type RequestContext } from "@rito/module-kit";
import { AgentConnectionRepository } from "../../repositories/agent-connection-repository.ts";

/** Só as conexões da própria pessoa. */
export class ListAgentConnectionsUseCase {
	readonly #db: ModuleDb;

	constructor(deps: { db: ModuleDb }) {
		this.#db = deps.db;
	}

	async execute(ctx: RequestContext) {
		assertHuman(ctx, "agent_connection.list");
		const { userId } = ctx.actor;
		const rows = await this.#db.run(ctx, ({ tx }) =>
			new AgentConnectionRepository(tx).listByUser(userId),
		);
		return rows.map((row) => ({
			clientId: row.clientId,
			name: row.name ?? "Agente sem nome",
			scopes: row.scopes,
			connectedAt: row.createdAt?.toISOString() ?? null,
		}));
	}
}
