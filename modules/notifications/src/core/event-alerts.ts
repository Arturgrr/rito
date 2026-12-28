import {
	type AgendaApi,
	agentDraftCreated,
	appointmentCancelled,
	appointmentProposed,
	appointmentScheduled,
	type CourtsApi,
	type DeadlinesApi,
	deadlineChanged,
	deadlineCompleted,
	deadlineConfirmed,
	deadlineProposed,
	documentReviewed,
	type IdentityApi,
	movementsAdded,
	noticeChanged,
	noticeHandled,
	noticeReceived,
	syncFailing,
	syncRecovered,
} from "@rito/contracts";
import type { ModuleDb, Transaction } from "@rito/db";
import {
	type CivilDate,
	daysBetween,
	type EventEnvelope,
	type Logger,
	type RequestContext,
	type Subscription,
	subscribe,
} from "@rito/module-kit";
import { and, like, ne, or } from "drizzle-orm";
import type { z } from "zod";
import { notifications } from "../persistence/schema.ts";
import {
	type Alert,
	aboutSubject,
	type OutsideChannels,
	raiseAlerts,
	settleAlerts,
} from "./alerts.ts";
import { closeSubject, wasClosed } from "./closures.ts";
import { appointmentsAround, isUpcoming, startOf } from "./current-state.ts";
import { refreshDeadlineAlerts } from "./deadline-alerts.ts";
import { paths } from "./links.ts";
import {
	appointmentText,
	deadlineToReview,
	SOURCE_NAMES,
	syncProblemText,
	whenText,
} from "./messages.ts";
import { agentText, dateText } from "./text.ts";

export interface EventAlertDeps {
	identity: IdentityApi;
	deadlines: DeadlinesApi;
	agenda: AgendaApi;
	courts: CourtsApi;
}

/**
 * Cada evento tem sua fila, então podem chegar fora de ordem ("cumprido" antes de "proposto"). Por isso
 * quem cria aviso confere antes a situação atual, e quem encerra não depende de o aviso já existir.
 */
export function eventAlerts(input: {
	db: ModuleDb;
	deps: EventAlertDeps;
	available: OutsideChannels;
	/** Pede o envio. Se falhar, a rotina periódica envia do mesmo jeito. */
	requestDelivery: (ctx: RequestContext) => Promise<void>;
	logger: Logger;
	now: () => Date;
}): readonly Subscription[] {
	const { db, deps, available, requestDelivery, logger, now } = input;

	async function notify(
		ctx: RequestContext,
		event: EventEnvelope,
		handler: string,
		alert: Alert | null,
		settle?: (tx: Transaction) => Promise<void>,
	) {
		const everyone = alert ? await deps.identity.listMembers(ctx) : [];
		if (alert && everyone.length === 0) {
			throw new Error("Escritório sem pessoas para avisar.");
		}
		// Quem mexeu na própria agenda já sabe. Prazo e publicação avisam todo mundo, sem exceção.
		const author =
			alert?.category === "appointment" && event.actor.kind === "user"
				? event.actor.userId
				: null;
		const members = everyone.filter(({ userId }) => userId !== author);
		let queued = false;
		await db.runOnce(ctx, event, handler, async (uow) => {
			await settle?.(uow.tx);
			if (
				alert &&
				!(await wasClosed(uow.tx, alert.subject, event.occurredAt))
			) {
				queued = await raiseAlerts(uow, ctx, members, [alert], {
					available,
					now: now(),
				});
			}
		});
		if (queued) await requestDelivery(ctx);
	}

	return [
		subscribe(noticeReceived, "alert-notice-received", (ctx, event) => {
			const { noticeId, courtCode, publishedOn } = event.payload;
			const again = event.payload.republicationOf ? " (republicação)" : "";
			return notify(ctx, event, "alert-notice-received", {
				category: "notice",
				dedupeKey: `notice:${noticeId}`,
				title: `Nova publicação do ${courtCode}${again}`,
				body: noticeBody(event.payload),
				outsideText: `Nova publicação do ${courtCode}${again}, com data de ${dateText(publishedOn)}.`,
				path: paths.notice(noticeId),
				subject: { type: "notice", id: noticeId, state: event.occurredAt },
			});
		}),

		// O aviso da publicação original continua: quem ainda não a leu precisa ver as duas coisas.
		subscribe(noticeChanged, "alert-notice-changed", (ctx, event) => {
			const { noticeId, courtCode, change, reason } = event.payload;
			const title = `O tribunal ${NOTICE_CHANGES[change]} (${courtCode})`;
			return notify(ctx, event, "alert-notice-changed", {
				category: "notice",
				dedupeKey: `notice:${noticeId}:${change}:${event.id}`,
				title,
				body: [
					noticeBody(event.payload),
					reason && `Motivo informado: ${reason.slice(0, 300)}`,
					"Confira se o prazo precisa mudar. O Rito não altera sozinho prazo que uma pessoa já conferiu.",
				]
					.filter(Boolean)
					.join("\n"),
				outsideText: `${title}. Confira se o prazo precisa mudar.`,
				path: paths.notice(noticeId),
				subject: { type: "notice", id: noticeId, state: event.occurredAt },
			});
		}),

		subscribe(
			deadlineProposed,
			"alert-deadline-proposed",
			async (ctx, event) => {
				const { deadlineId, dueOn } = event.payload;
				const current = await pendingDeadline(ctx, deadlineId, dueOn);
				await notify(
					ctx,
					event,
					"alert-deadline-proposed",
					current?.status === "proposed" && current.dueOn === dueOn
						? deadlineToReview(current)
						: null,
				);
			},
		),

		subscribe(
			deadlineChanged,
			"refresh-deadline-changed",
			async (ctx, event) => {
				const { deadlineId, dueOn, previousDueOn } = event.payload;
				const until =
					daysBetween(previousDueOn, dueOn) > 0 ? dueOn : previousDueOn;
				const current = await pendingDeadline(ctx, deadlineId, until);
				await notify(
					ctx,
					event,
					"refresh-deadline-changed",
					// Os lembretes de 5, 2, 1 dias saem da rotina, já com a data nova.
					current?.status === "proposed" ? deadlineToReview(current) : null,
					(tx) =>
						current
							? refreshDeadlineAlerts(tx, current)
							: settleAlerts(
									tx,
									aboutSubject({ type: "deadline", id: deadlineId }),
								),
				);
			},
		),

		subscribe(
			deadlineConfirmed,
			"settle-deadline-confirmed",
			async (ctx, event) => {
				const { deadlineId: id, dueOn } = event.payload;
				const current = await pendingDeadline(ctx, id, dueOn);
				await notify(
					ctx,
					event,
					"settle-deadline-confirmed",
					null,
					async (tx) => {
						await settleAlerts(
							tx,
							and(
								aboutSubject({ type: "deadline", id }),
								like(notifications.dedupeKey, "%:proposed"),
							),
						);
						// Confirmar com outra data também muda o que os avisos dizem.
						if (current) await refreshDeadlineAlerts(tx, current);
					},
				);
			},
		),

		subscribe(deadlineCompleted, "settle-deadline-completed", (ctx, event) =>
			notify(ctx, event, "settle-deadline-completed", null, (tx) =>
				settleAlerts(
					tx,
					aboutSubject({ type: "deadline", id: event.payload.deadlineId }),
				),
			),
		),

		subscribe(
			appointmentProposed,
			"alert-appointment-proposed",
			async (ctx, event) => {
				const { appointmentId: id, title } = event.payload;
				const state = startOf(event.payload);
				// Descartar não gera evento, e confirmar pode ter chegado antes.
				const current = (
					await appointmentsAround(deps.agenda, ctx, [state])
				).find((item) => item.id === id);
				await notify(
					ctx,
					event,
					"alert-appointment-proposed",
					current?.status === "proposed"
						? {
								category: "appointment",
								dedupeKey: `appointment:${id}:${state}:proposed`,
								title: "Um agente propôs um compromisso; confirme ou descarte",
								body: `${appointmentText(current)}\nTítulo escrito pelo agente: ${agentText(title)}`,
								outsideText: "Um agente propôs um compromisso.",
								path: paths.appointment(id),
								subject: { type: "appointment", id, state },
								inAppOnly: true,
							}
						: null,
				);
			},
		),

		subscribe(
			appointmentScheduled,
			"alert-appointment-scheduled",
			async (ctx, event) => {
				const { appointmentId: id, title } = event.payload;
				const state = startOf(event.payload);
				const current = (
					await appointmentsAround(deps.agenda, ctx, [state])
				).find((item) => item.id === id && startOf(item) === state);
				const upcoming = current && isUpcoming(current) ? current : null;
				await notify(
					ctx,
					event,
					"alert-appointment-scheduled",
					upcoming && new Date(state) > now()
						? {
								category: "appointment",
								dedupeKey: `appointment:${id}:${state}:scheduled`,
								title: `Na agenda: ${appointmentText(upcoming)}`,
								body: title,
								outsideText: `Na agenda: ${appointmentText(upcoming)}.`,
								path: paths.appointment(id),
								subject: { type: "appointment", id, state },
								needsRecheck: true,
								expiresAt: new Date(state),
							}
						: null,
					// Confirmado, ninguém mais precisa decidir. Remarcado, o horário anterior não vale mais.
					(tx) =>
						settleAlerts(
							tx,
							and(
								aboutSubject({ type: "appointment", id }),
								or(
									like(notifications.dedupeKey, "%:proposed"),
									upcoming ? ne(notifications.subjectState, state) : undefined,
								),
							),
						),
				);
			},
		),

		subscribe(
			appointmentCancelled,
			"alert-appointment-cancelled",
			(ctx, event) => {
				const { appointmentId: id, title } = event.payload;
				const startsAt = new Date(event.payload.startsAt);
				const text = `Compromisso de ${whenText(startsAt)} foi cancelado`;
				return notify(
					ctx,
					event,
					"alert-appointment-cancelled",
					startsAt > now()
						? {
								category: "appointment",
								dedupeKey: `appointment:${id}:${startsAt.toISOString()}:cancelled`,
								title: text,
								body: title,
								outsideText: `${text}.`,
								path: paths.appointment(id),
								subject: {
									type: "appointment",
									id,
									state: startsAt.toISOString(),
								},
								expiresAt: startsAt,
							}
						: null,
					(tx) => settleAlerts(tx, aboutSubject({ type: "appointment", id })),
				);
			},
		),

		subscribe(syncFailing, "alert-sync-failing", async (ctx, event) => {
			const { source, since, detail } = event.payload;
			const current = await currentSync(ctx, source);
			const text =
				(current && syncProblemText(current)) ??
				`Não consegui consultar o ${SOURCE_NAMES[source]} desde ${whenText(new Date(since))}. Pode haver novidade que o Rito ainda não viu: confira no site.`;
			await notify(
				ctx,
				event,
				"alert-sync-failing",
				current?.status === "ok"
					? null
					: {
							category: "court_sync",
							dedupeKey: `sync:${source}:failing:${event.id}`,
							title: `Falha ao consultar o ${SOURCE_NAMES[source]}`,
							body: `${text}\n${detail}`,
							outsideText: text,
							path: paths.courtSync,
							subject: { type: "court_source", id: source },
						},
			);
		}),

		subscribe(syncRecovered, "alert-sync-recovered", (ctx, event) => {
			const { source } = event.payload;
			const text = `A consulta ao ${SOURCE_NAMES[source]} voltou a funcionar`;
			return notify(
				ctx,
				event,
				"alert-sync-recovered",
				{
					category: "court_sync",
					dedupeKey: `sync:${source}:recovered:${event.id}`,
					title: text,
					body: null,
					outsideText: `${text}.`,
					path: paths.courtSync,
					subject: { type: "court_source", id: source },
				},
				(tx) =>
					settleAlerts(tx, aboutSubject({ type: "court_source", id: source })),
			);
		}),

		subscribe(movementsAdded, "alert-movements-added", async (ctx, event) => {
			const { proceedingId, caseId, cnjNumber, source, latestTitle, latestOn } =
				event.payload;
			// Quem digitou o andamento já sabe dele.
			if (source === "manual") return;
			await notify(
				ctx,
				event,
				"alert-movements-added",
				{
					category: "movement",
					dedupeKey: `movement:${proceedingId}:${event.id}`,
					title: `Andamento novo no processo ${formatCnj(cnjNumber)}`,
					body: `Mais recente, de ${dateText(latestOn)}: ${latestTitle.slice(0, 200)}`,
					outsideText: "Há andamento novo em um processo.",
					path: paths.case(caseId),
					subject: { type: "proceeding", id: proceedingId },
				},
				// Um aviso por processo: o novo toma o lugar do que ainda não foi lido.
				(tx) =>
					settleAlerts(
						tx,
						aboutSubject({ type: "proceeding", id: proceedingId }),
					),
			);
		}),

		subscribe(agentDraftCreated, "alert-agent-draft-created", (ctx, event) => {
			const { documentId, title } = event.payload;
			return notify(ctx, event, "alert-agent-draft-created", {
				category: "document",
				dedupeKey: `document:${documentId}:agent_draft`,
				title: "Rascunho escrito por agente de IA espera revisão",
				body: agentText(title),
				outsideText: "Um rascunho escrito por agente de IA espera sua revisão.",
				path: paths.document(documentId),
				subject: { type: "document", id: documentId, state: event.occurredAt },
			});
		}),

		subscribe(documentReviewed, "settle-document-reviewed", (ctx, event) =>
			notify(ctx, event, "settle-document-reviewed", null, (tx) =>
				closeSubject(
					tx,
					ctx,
					{ type: "document", id: event.payload.documentId },
					event.occurredAt,
				),
			),
		),

		subscribe(noticeHandled, "settle-notice-handled", (ctx, event) =>
			notify(ctx, event, "settle-notice-handled", null, (tx) =>
				closeSubject(
					tx,
					ctx,
					{ type: "notice", id: event.payload.noticeId },
					event.occurredAt,
				),
			),
		),
	];

	async function pendingDeadline(
		ctx: RequestContext,
		id: string,
		until: CivilDate,
	) {
		const pending = await deps.deadlines.listPending(ctx, { until });
		return pending.find((item) => item.id === id) ?? null;
	}

	/** `null` se não deu para saber: na dúvida, o aviso de falha sai. */
	async function currentSync(ctx: RequestContext, source: string) {
		try {
			const statuses = await deps.courts.syncStatus(ctx);
			return statuses.find((item) => item.source === source) ?? null;
		} catch (error) {
			logger.warn({ err: error }, "could not read court sync status");
			return null;
		}
	}
}

const NOTICE_CHANGES: Record<
	z.output<typeof noticeChanged.schema>["change"],
	string
> = {
	rectified: "alterou uma publicação",
	cancelled: "cancelou uma publicação",
	reactivated: "reativou uma publicação que tinha cancelado",
};

function noticeBody(
	notice: Pick<
		z.output<typeof noticeReceived.schema>,
		"kind" | "court" | "cnjNumber" | "publishedOn"
	>,
): string {
	return [
		notice.kind,
		notice.court,
		notice.cnjNumber && `Processo ${formatCnj(notice.cnjNumber)}`,
		`Publicada em ${dateText(notice.publishedOn)}`,
	]
		.filter(Boolean)
		.join("\n");
}

function formatCnj(digits: string): string {
	return digits.replace(
		/^(\d{7})(\d{2})(\d{4})(\d)(\d{2})(\d{4})$/,
		"$1-$2.$3.$4.$5.$6",
	);
}
