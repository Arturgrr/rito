import type { ModuleDb } from "@rito/db";
import type { RequestContext } from "@rito/module-kit";
import { AgentConnectionRepository } from "../../repositories/agent-connection-repository.ts";
import { anonymousContext } from "../anonymous-context.ts";
import type { GetMembershipUseCase } from "./getMembership-usecase.ts";

/** Contexto de um agente de IA, ou `null` se a pessoa revogou o acesso ou está sem 2FA. */
export class GetAgentContextUseCase {
	readonly #db: ModuleDb;
	readonly #getMembership: GetMembershipUseCase;

	constructor(deps: { db: ModuleDb; getMembership: GetMembershipUseCase }) {
		this.#db = deps.db;
		this.#getMembership = deps.getMembership;
	}

	async execute(input: {
		userId: string;
		clientId: string;
		requestId: string;
		/** Quando o token foi emitido, em segundos. */
		issuedAt: number;
	}): Promise<RequestContext | null> {
		const authorized = await this.#db.run(anonymousContext(), ({ tx }) =>
			new AgentConnectionRepository(tx).isAuthorized(input),
		);
		if (!authorized) return null;
		const membership = await this.#getMembership.execute(input.userId);
		if (!membership) return null;
		return {
			tenantId: membership.tenantId,
			requestId: input.requestId,
			actor: {
				kind: "agent",
				userId: input.userId,
				role: membership.role,
				clientId: input.clientId,
			},
		};
	}
}
