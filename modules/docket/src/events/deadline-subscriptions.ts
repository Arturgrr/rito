import {
	noticeChanged,
	noticeHandled,
	noticeLinked,
	noticeReceived,
	proceedingRegistered,
} from "@rito/contracts";
import { type Subscription, subscribe } from "@rito/module-kit";
import type { DeadlineUseCases } from "../usecases/deadlines/index.ts";

/** O que acontece com publicação e processo e mexe nos prazos. */
export const deadlineSubscriptions = (
	useCases: DeadlineUseCases,
): Subscription[] => [
	subscribe(noticeReceived, "propose-deadlines", (ctx, event) =>
		useCases.proposeDeadlinesFromNotice.execute(ctx, event),
	),
	subscribe(noticeChanged, "apply-notice-change", (ctx, event) =>
		useCases.applyNoticeChange.execute(ctx, event),
	),
	subscribe(noticeHandled, "follow-notice-handled", (ctx, event) =>
		useCases.followNoticeHandled.execute(ctx, event),
	),
	// Liga a publicação que chegou antes do cadastro do processo, e acompanha o processo que uma pessoa
	// mudou de caso. Também é o que esconde do agente o prazo de um processo que se descobre sigiloso.
	// Sem `runOnce`: o usecase pergunta o caso de agora, então repetir ou trocar a ordem dá no mesmo.
	subscribe(proceedingRegistered, "link-proceeding", (ctx, event) =>
		useCases.syncDeadlineCases.execute(ctx, {
			cnjNumber: event.payload.cnjNumber,
		}),
	),
	subscribe(noticeLinked, "follow-notice-link", (ctx, event) =>
		useCases.followNoticeLink.execute(ctx, event),
	),
];
