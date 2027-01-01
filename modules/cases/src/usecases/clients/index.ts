import type { ModuleDb } from "@rito/db";
import { AddClientContactUseCase } from "./addClientContact-usecase.ts";
import { ArchiveClientUseCase } from "./archiveClient-usecase.ts";
import { CreateClientUseCase } from "./createClient-usecase.ts";
import { DescribeClientForAgentUseCase } from "./describeClientForAgent-usecase.ts";
import { GetClientUseCase } from "./getClient-usecase.ts";
import { GetClientQualificationUseCase } from "./getClientQualification-usecase.ts";
import { GetClientSummariesUseCase } from "./getClientSummaries-usecase.ts";
import { GetClientSummaryUseCase } from "./getClientSummary-usecase.ts";
import { ListClientsUseCase } from "./listClients-usecase.ts";
import { RemoveClientContactUseCase } from "./removeClientContact-usecase.ts";
import { SearchClientsUseCase } from "./searchClients-usecase.ts";
import { UnarchiveClientUseCase } from "./unarchiveClient-usecase.ts";
import { UpdateClientUseCase } from "./updateClient-usecase.ts";
import { UpdateClientContactUseCase } from "./updateClientContact-usecase.ts";

export function createClientUseCases(deps: { db: ModuleDb }) {
	return {
		addClientContact: new AddClientContactUseCase(deps),
		archiveClient: new ArchiveClientUseCase(deps),
		createClient: new CreateClientUseCase(deps),
		describeClientForAgent: new DescribeClientForAgentUseCase(deps),
		getClient: new GetClientUseCase(deps),
		getClientQualification: new GetClientQualificationUseCase(deps),
		getClientSummaries: new GetClientSummariesUseCase(deps),
		getClientSummary: new GetClientSummaryUseCase(deps),
		listClients: new ListClientsUseCase(deps),
		removeClientContact: new RemoveClientContactUseCase(deps),
		searchClients: new SearchClientsUseCase(deps),
		unarchiveClient: new UnarchiveClientUseCase(deps),
		updateClient: new UpdateClientUseCase(deps),
		updateClientContact: new UpdateClientContactUseCase(deps),
	};
}

export type ClientUseCases = ReturnType<typeof createClientUseCases>;
