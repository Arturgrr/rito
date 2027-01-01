import type { ModuleDb } from "@rito/db";
import type { Logger } from "@rito/module-kit";
import type { ClientUseCases } from "../clients/index.ts";
import type { NoteUseCases } from "../notes/index.ts";
import { CaseViews } from "./case-views.ts";
import { CloseCaseUseCase } from "./closeCase-usecase.ts";
import { CreateCaseUseCase } from "./createCase-usecase.ts";
import { DescribeCaseForAgentUseCase } from "./describeCaseForAgent-usecase.ts";
import { GetCaseUseCase } from "./getCase-usecase.ts";
import { GetCaseSummariesUseCase } from "./getCaseSummaries-usecase.ts";
import { GetCaseSummaryUseCase } from "./getCaseSummary-usecase.ts";
import { GetCaseTimelineUseCase } from "./getCaseTimeline-usecase.ts";
import { ListCasesUseCase } from "./listCases-usecase.ts";
import { ListCasesByClientUseCase } from "./listCasesByClient-usecase.ts";
import { ReopenCaseUseCase } from "./reopenCase-usecase.ts";
import { SearchCasesUseCase } from "./searchCases-usecase.ts";
import { SetCaseAgentAccessUseCase } from "./setCaseAgentAccess-usecase.ts";
import { UpdateCaseUseCase } from "./updateCase-usecase.ts";

export function createCaseUseCases(input: {
	db: ModuleDb;
	logger: Logger;
	clients: ClientUseCases;
	notes: NoteUseCases;
}) {
	const { db, logger, clients, notes } = input;
	const { getClientSummaries, searchClients } = clients;
	const views = new CaseViews({ getClientSummaries, logger });
	const getCase = new GetCaseUseCase({ db, views });
	return {
		closeCase: new CloseCaseUseCase({ db, views }),
		createCase: new CreateCaseUseCase({ db, views, getClientSummaries }),
		describeCaseForAgent: new DescribeCaseForAgentUseCase({
			getCase,
			listRecentCaseNotes: notes.listRecentCaseNotes,
		}),
		getCase,
		getCaseSummaries: new GetCaseSummariesUseCase({ db }),
		getCaseSummary: new GetCaseSummaryUseCase({ db }),
		getCaseTimeline: new GetCaseTimelineUseCase({ db }),
		listCases: new ListCasesUseCase({ db, views, searchClients, logger }),
		listCasesByClient: new ListCasesByClientUseCase({ db }),
		reopenCase: new ReopenCaseUseCase({ db, views }),
		searchCases: new SearchCasesUseCase({ db, searchClients, logger }),
		setCaseAgentAccess: new SetCaseAgentAccessUseCase({ db, views }),
		updateCase: new UpdateCaseUseCase({ db, views, getClientSummaries }),
	};
}

export type CaseUseCases = ReturnType<typeof createCaseUseCases>;
