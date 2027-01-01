import type { CasesApi } from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import type { Logger } from "@rito/module-kit";
import type { Clock } from "../../providers/clock-provider.ts";
import type { ListSourceStatusesUseCase } from "../court-sync/listSourceStatuses-usecase.ts";
import { GetCourtNoticeUseCase } from "./getCourtNotice-usecase.ts";
import { HandleOlderNoticesUseCase } from "./handleOlderNotices-usecase.ts";
import { LinkCourtNoticeUseCase } from "./linkCourtNotice-usecase.ts";
import { ListCourtNoticesUseCase } from "./listCourtNotices-usecase.ts";
import { ListNoticesForAgentUseCase } from "./listNoticesForAgent-usecase.ts";
import { ListUnhandledNoticesUseCase } from "./listUnhandledNotices-usecase.ts";
import { MarkCourtNoticeHandledUseCase } from "./markCourtNoticeHandled-usecase.ts";
import { MarkCourtNoticeUnhandledUseCase } from "./markCourtNoticeUnhandled-usecase.ts";
import {
	PrepareNoticesUseCase,
	type PublicationDate,
} from "./prepareNotices-usecase.ts";
import { PreviewOlderNoticesUseCase } from "./previewOlderNotices-usecase.ts";
import { ReadNoticeForAgentUseCase } from "./readNoticeForAgent-usecase.ts";
import { RegisterCourtNoticeUseCase } from "./registerCourtNotice-usecase.ts";
import { ReportPendingSecrecyUseCase } from "./reportPendingSecrecy-usecase.ts";
import { SealProceedingUseCase } from "./sealProceeding-usecase.ts";
import { SearchNoticesUseCase } from "./searchNotices-usecase.ts";

export function createNoticeUseCases(deps: {
	db: ModuleDb;
	cases: CasesApi;
	publicationDate: PublicationDate;
	listSourceStatuses: ListSourceStatusesUseCase;
	clock: Clock;
	logger: Logger;
}) {
	const searchNotices = new SearchNoticesUseCase(deps);
	const getCourtNotice = new GetCourtNoticeUseCase(deps);
	const sealProceeding = new SealProceedingUseCase(deps);
	const prepareNotices = new PrepareNoticesUseCase({ ...deps, sealProceeding });
	const reportPendingSecrecy = new ReportPendingSecrecyUseCase({
		...deps,
		sealProceeding,
	});
	return {
		getCourtNotice,
		handleOlderNotices: new HandleOlderNoticesUseCase(deps),
		linkCourtNotice: new LinkCourtNoticeUseCase({
			...deps,
			reportPendingSecrecy,
		}),
		listCourtNotices: new ListCourtNoticesUseCase(deps),
		listNoticesForAgent: new ListNoticesForAgentUseCase({
			...deps,
			searchNotices,
		}),
		listUnhandledNotices: new ListUnhandledNoticesUseCase({ searchNotices }),
		markCourtNoticeHandled: new MarkCourtNoticeHandledUseCase(deps),
		markCourtNoticeUnhandled: new MarkCourtNoticeUnhandledUseCase(deps),
		prepareNotices,
		previewOlderNotices: new PreviewOlderNoticesUseCase(deps),
		readNoticeForAgent: new ReadNoticeForAgentUseCase(deps),
		registerCourtNotice: new RegisterCourtNoticeUseCase({
			...deps,
			prepareNotices,
			getCourtNotice,
		}),
		reportPendingSecrecy,
		sealProceeding,
	};
}

export type NoticeUseCases = ReturnType<typeof createNoticeUseCases>;
