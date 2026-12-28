import {
	agentDraftCreated,
	appointmentCancelled,
	appointmentProposed,
	appointmentScheduled,
	deadlineChanged,
	deadlineCompleted,
	deadlineConfirmed,
	deadlineProposed,
	documentReviewed,
	movementsAdded,
	noticeChanged,
	noticeHandled,
	noticeReceived,
	syncFailing,
	syncRecovered,
} from "@rito/contracts";
import {
	type EventDefinition,
	type EventEnvelope,
	type RequestContext,
	type Subscription,
	subscribe,
} from "@rito/module-kit";
import type { z } from "zod";
import type { AlertUseCases } from "../usecases/alerts/index.ts";

export function eventSubscriptions(
	useCases: AlertUseCases,
): readonly Subscription[] {
	return [
		on(noticeReceived, useCases.alertNoticeReceived),
		on(noticeChanged, useCases.alertNoticeChanged),
		on(deadlineProposed, useCases.alertDeadlineProposed),
		on(deadlineChanged, useCases.refreshDeadlineChanged),
		on(deadlineConfirmed, useCases.settleDeadlineConfirmed),
		on(deadlineCompleted, useCases.settleDeadlineCompleted),
		on(appointmentProposed, useCases.alertAppointmentProposed),
		on(appointmentScheduled, useCases.alertAppointmentScheduled),
		on(appointmentCancelled, useCases.alertAppointmentCancelled),
		on(syncFailing, useCases.alertSyncFailing),
		on(syncRecovered, useCases.alertSyncRecovered),
		on(movementsAdded, useCases.alertMovementsAdded),
		on(agentDraftCreated, useCases.alertAgentDraftCreated),
		on(documentReviewed, useCases.settleDocumentReviewed),
		on(noticeHandled, useCases.settleNoticeHandled),
	];
}

/** O usecase guarda o nome do tratamento, que é o mesmo do `runOnce`. */
const on = <Schema extends z.ZodType>(
	event: EventDefinition<Schema>,
	useCase: {
		readonly handler: string;
		execute(
			ctx: RequestContext,
			event: EventEnvelope<z.output<Schema>>,
		): Promise<void>;
	},
): Subscription =>
	subscribe(event, useCase.handler, (ctx, envelope) =>
		useCase.execute(ctx, envelope),
	);
