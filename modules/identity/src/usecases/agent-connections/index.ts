import type { ModuleDb } from "@rito/db";
import { ListAgentConnectionsUseCase } from "./listAgentConnections-usecase.ts";
import { RevokeAgentConnectionUseCase } from "./revokeAgentConnection-usecase.ts";

export function createAgentConnectionUseCases(deps: { db: ModuleDb }) {
	return {
		listAgentConnections: new ListAgentConnectionsUseCase(deps),
		revokeAgentConnection: new RevokeAgentConnectionUseCase(deps),
	};
}

export type AgentConnectionUseCases = ReturnType<
	typeof createAgentConnectionUseCases
>;
