import type { ModuleDb } from "@rito/db";
import { assertHuman, notFound, type RequestContext } from "@rito/module-kit";
import { AgentConnectionRepository } from "../../repositories/agent-connection-repository.ts";

/** Vale na hora: cada chamada do agente confere se a autorização ainda existe. */
export class RevokeAgentConnectionUseCase {
	readonly #db: ModuleDb;

	constructor(deps: { db: ModuleDb }) {
		this.#db = deps.db;
	}

	async execute(ctx: RequestContext, clientId: string): Promise<void> {
		assertHuman(ctx, "agent_connection.revoke");
		const { userId } = ctx.actor;
		await this.#db.run(ctx, async ({ tx, audit }) => {
			const revoked = await new AgentConnectionRepository(tx).revoke(
				userId,
				clientId,
			);
			if (!revoked) throw notFound("Conexão");
			await audit({
				action: "agent_connection.revoked",
				entityType: "agent_connection",
				entityId: null,
				summary: "Acesso de um agente de IA foi revogado.",
			});
		});
	}
}
