import type { CasesApi, DeadlinesApi } from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import type { JobQueue, Logger } from "@rito/module-kit";
import { ApplyNoticeChangeUseCase } from "./applyNoticeChange-usecase.ts";
import { CalculateDeadlineUseCase } from "./calculateDeadline-usecase.ts";
import { CompleteDeadlineUseCase } from "./completeDeadline-usecase.ts";
import { ConfirmDeadlineUseCase } from "./confirmDeadline-usecase.ts";
import { CreateDeadlineUseCase } from "./createDeadline-usecase.ts";
import { DismissDeadlineUseCase } from "./dismissDeadline-usecase.ts";
import { DismissHandledDeadlinesUseCase } from "./dismissHandledDeadlines-usecase.ts";
import { FollowNoticeHandledUseCase } from "./followNoticeHandled-usecase.ts";
import { FollowNoticeLinkUseCase } from "./followNoticeLink-usecase.ts";
import { GetDeadlineUseCase } from "./getDeadline-usecase.ts";
import { GetDeadlineBoardUseCase } from "./getDeadlineBoard-usecase.ts";
import { GetPublicationDateUseCase } from "./getPublicationDate-usecase.ts";
import { ListCaseDeadlinesUseCase } from "./listCaseDeadlines-usecase.ts";
import { ListDeadlinesUseCase } from "./listDeadlines-usecase.ts";
import { ListPendingDeadlinesUseCase } from "./listPendingDeadlines-usecase.ts";
import { ProposeDeadlineUseCase } from "./proposeDeadline-usecase.ts";
import { ProposeDeadlinesFromNoticeUseCase } from "./proposeDeadlinesFromNotice-usecase.ts";
import { ReopenDeadlineUseCase } from "./reopenDeadline-usecase.ts";
import { SyncDeadlineCasesUseCase } from "./syncDeadlineCases-usecase.ts";
import { UpdateDeadlineUseCase } from "./updateDeadline-usecase.ts";

export function createDeadlineUseCases(input: {
	db: ModuleDb;
	cases: CasesApi;
	logger: Logger;
	jobs: JobQueue;
}) {
	const listDeadlines = new ListDeadlinesUseCase(input);
	const deps = {
		...input,
		syncDeadlineCases: new SyncDeadlineCasesUseCase(input),
		dismissHandledDeadlines: new DismissHandledDeadlinesUseCase(input),
	};
	return {
		applyNoticeChange: new ApplyNoticeChangeUseCase(deps),
		calculateDeadline: new CalculateDeadlineUseCase(deps),
		completeDeadline: new CompleteDeadlineUseCase(deps),
		confirmDeadline: new ConfirmDeadlineUseCase(deps),
		createDeadline: new CreateDeadlineUseCase(deps),
		dismissDeadline: new DismissDeadlineUseCase(deps),
		followNoticeHandled: new FollowNoticeHandledUseCase(deps),
		followNoticeLink: new FollowNoticeLinkUseCase(deps),
		getDeadline: new GetDeadlineUseCase(deps),
		getDeadlineBoard: new GetDeadlineBoardUseCase({ listDeadlines }),
		getPublicationDate: new GetPublicationDateUseCase(deps),
		listCaseDeadlines: new ListCaseDeadlinesUseCase(deps),
		listDeadlines,
		listPendingDeadlines: new ListPendingDeadlinesUseCase(deps),
		proposeDeadline: new ProposeDeadlineUseCase(deps),
		proposeDeadlinesFromNotice: new ProposeDeadlinesFromNoticeUseCase(deps),
		reopenDeadline: new ReopenDeadlineUseCase(deps),
		syncDeadlineCases: deps.syncDeadlineCases,
		updateDeadline: new UpdateDeadlineUseCase(deps),
	};
}

export type DeadlineUseCases = ReturnType<typeof createDeadlineUseCases>;

/** O contrato que os outros módulos recebem. */
export function createDeadlinesApi(useCases: DeadlineUseCases): DeadlinesApi {
	return {
		publicationDate: (ctx, input) =>
			useCases.getPublicationDate.execute(ctx, input),
		compute: (ctx, input) => useCases.calculateDeadline.execute(ctx, input),
		listPending: (ctx, input) =>
			useCases.listPendingDeadlines.execute(ctx, input),
		listByCase: (ctx, caseId) =>
			useCases.listCaseDeadlines.execute(ctx, caseId),
	};
}
