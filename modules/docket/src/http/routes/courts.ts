import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { CourtUseCases } from "../../usecases/court-sync/index.ts";
import { getCourtSyncStatusController } from "../controllers/court-sync/getCourtSyncStatus-controller.ts";
import { getDatajudSnapshotController } from "../controllers/court-sync/getDatajudSnapshot-controller.ts";
import { resolveCourtSyncProblemController } from "../controllers/court-sync/resolveCourtSyncProblem-controller.ts";
import { syncCourtsNowController } from "../controllers/court-sync/syncCourtsNow-controller.ts";
import { getCourtNoticeController } from "../controllers/notices/getCourtNotice-controller.ts";
import { handleOlderNoticesController } from "../controllers/notices/handleOlderNotices-controller.ts";
import { linkCourtNoticeController } from "../controllers/notices/linkCourtNotice-controller.ts";
import { listCourtNoticesController } from "../controllers/notices/listCourtNotices-controller.ts";
import { markCourtNoticeHandledController } from "../controllers/notices/markCourtNoticeHandled-controller.ts";
import { markCourtNoticeUnhandledController } from "../controllers/notices/markCourtNoticeUnhandled-controller.ts";
import { previewOlderNoticesController } from "../controllers/notices/previewOlderNotices-controller.ts";
import { registerCourtNoticeController } from "../controllers/notices/registerCourtNotice-controller.ts";

export function courtsRoutes(useCases: CourtUseCases): FastifyPluginAsyncZod {
	return async (app) => {
		app.register(listCourtNoticesController(useCases.listCourtNotices));
		app.register(registerCourtNoticeController(useCases.registerCourtNotice));
		app.register(getCourtNoticeController(useCases.getCourtNotice));
		app.register(
			markCourtNoticeHandledController(useCases.markCourtNoticeHandled),
		);
		app.register(previewOlderNoticesController(useCases.previewOlderNotices));
		app.register(handleOlderNoticesController(useCases.handleOlderNotices));
		app.register(
			markCourtNoticeUnhandledController(useCases.markCourtNoticeUnhandled),
		);
		app.register(linkCourtNoticeController(useCases.linkCourtNotice));
		app.register(getCourtSyncStatusController(useCases.getCourtSyncStatus));
		app.register(syncCourtsNowController(useCases.syncCourtsNow));
		app.register(
			resolveCourtSyncProblemController(useCases.resolveCourtSyncProblem),
		);
		app.register(getDatajudSnapshotController(useCases.getDatajudSnapshot));
	};
}
