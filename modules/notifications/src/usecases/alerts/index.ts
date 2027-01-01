import type { AgendaApi, CourtsApi, DeadlinesApi } from "@rito/contracts";
import type { Logger } from "@rito/module-kit";
import { AlertAgentDraftCreatedUseCase } from "./alertAgentDraftCreated-usecase.ts";
import { AlertAppointmentCancelledUseCase } from "./alertAppointmentCancelled-usecase.ts";
import { AlertAppointmentProposedUseCase } from "./alertAppointmentProposed-usecase.ts";
import { AlertAppointmentScheduledUseCase } from "./alertAppointmentScheduled-usecase.ts";
import { AlertDeadlineProposedUseCase } from "./alertDeadlineProposed-usecase.ts";
import { AlertMovementsAddedUseCase } from "./alertMovementsAdded-usecase.ts";
import { AlertNoticeChangedUseCase } from "./alertNoticeChanged-usecase.ts";
import { AlertNoticeReceivedUseCase } from "./alertNoticeReceived-usecase.ts";
import { AlertSyncFailingUseCase } from "./alertSyncFailing-usecase.ts";
import { AlertSyncRecoveredUseCase } from "./alertSyncRecovered-usecase.ts";
import type { AlertDeps } from "./react-to-event.ts";
import { RefreshDeadlineChangedUseCase } from "./refreshDeadlineChanged-usecase.ts";
import { SettleDeadlineCompletedUseCase } from "./settleDeadlineCompleted-usecase.ts";
import { SettleDeadlineConfirmedUseCase } from "./settleDeadlineConfirmed-usecase.ts";
import { SettleDocumentReviewedUseCase } from "./settleDocumentReviewed-usecase.ts";
import { SettleNoticeHandledUseCase } from "./settleNoticeHandled-usecase.ts";

export function createAlertUseCases(
	deps: AlertDeps & {
		deadlines: DeadlinesApi;
		agenda: AgendaApi;
		courts: CourtsApi;
		logger: Logger;
	},
) {
	return {
		alertAgentDraftCreated: new AlertAgentDraftCreatedUseCase(deps),
		alertAppointmentCancelled: new AlertAppointmentCancelledUseCase(deps),
		alertAppointmentProposed: new AlertAppointmentProposedUseCase(deps),
		alertAppointmentScheduled: new AlertAppointmentScheduledUseCase(deps),
		alertDeadlineProposed: new AlertDeadlineProposedUseCase(deps),
		alertMovementsAdded: new AlertMovementsAddedUseCase(deps),
		alertNoticeChanged: new AlertNoticeChangedUseCase(deps),
		alertNoticeReceived: new AlertNoticeReceivedUseCase(deps),
		alertSyncFailing: new AlertSyncFailingUseCase(deps),
		alertSyncRecovered: new AlertSyncRecoveredUseCase(deps),
		refreshDeadlineChanged: new RefreshDeadlineChangedUseCase(deps),
		settleDeadlineCompleted: new SettleDeadlineCompletedUseCase(deps),
		settleDeadlineConfirmed: new SettleDeadlineConfirmedUseCase(deps),
		settleDocumentReviewed: new SettleDocumentReviewedUseCase(deps),
		settleNoticeHandled: new SettleNoticeHandledUseCase(deps),
	};
}

export type AlertUseCases = ReturnType<typeof createAlertUseCases>;
