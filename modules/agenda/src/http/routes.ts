import { appointmentKind, appointmentStatus } from "@rito/contracts";
import {
	civilDate,
	ctxOf,
	errorResponses,
	idParams,
	pageOf,
	pageQuery,
} from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { AgendaService } from "../core/agenda-service.ts";
import { appointmentDetails, appointmentFields } from "../core/inputs.ts";

const instant = z.iso.datetime({ offset: true });

const when = z.discriminatedUnion("allDay", [
	z.object({
		allDay: z.literal(false),
		startsAt: instant,
		endsAt: instant,
	}),
	z.object({
		allDay: z.literal(true),
		startsOn: civilDate,
		endsOn: civilDate.describe("Último dia, incluído"),
	}),
]);

const reasonBody = z.object({
	reason: z.string().trim().min(1).max(500).nullable().default(null),
});

const appointment = z.object({
	id: z.uuid(),
	title: z.string(),
	kind: appointmentKind,
	status: appointmentStatus,
	allDay: z.boolean(),
	startsAt: instant,
	endsAt: instant.describe("Fim exclusivo"),
	startsOn: civilDate,
	endsOn: civilDate.describe("Último dia ocupado, incluído"),
	location: z.string().nullable(),
	videoUrl: z.string().nullable(),
	caseId: z.uuid().nullable(),
	caseTitle: z.string().nullable(),
	notes: z.string().nullable(),
	proposedByAgent: z.boolean(),
	createdAt: instant,
});

const appointmentDetail = appointment.extend({
	/** Outros compromissos no mesmo horário. É aviso, não impede. */
	conflicts: z.array(
		appointment.pick({
			id: true,
			title: true,
			kind: true,
			status: true,
			startsAt: true,
			endsAt: true,
			allDay: true,
		}),
	),
	history: z.array(
		z.object({
			action: z.enum([
				"confirmed",
				"discarded",
				"rescheduled",
				"edited",
				"cancelled",
				"done",
			]),
			at: instant,
			userId: z.uuid(),
			reason: z.string().nullable(),
			previousStartsAt: instant.nullable(),
			previousEndsAt: instant.nullable(),
		}),
	),
});

const detailResponse = { 200: appointmentDetail, ...errorResponses };

export function agendaRoutes(service: AgendaService): FastifyPluginAsyncZod {
	return async (app) => {
		app.get(
			"/appointments",
			{
				schema: {
					operationId: "listAppointments",
					summary: "Compromissos de um período",
					description:
						"`from` e `to` são dias no fuso de São Paulo, os dois incluídos. Cancelados só aparecem com `status=cancelled`.",
					querystring: pageQuery.extend({
						from: civilDate,
						to: civilDate,
						status: appointmentStatus.optional(),
						caseId: z.uuid().optional(),
					}),
					response: { 200: pageOf(appointment), ...errorResponses },
				},
			},
			(request) => service.list(ctxOf(request), request.query),
		);

		app.post(
			"/appointments",
			{
				schema: {
					operationId: "createAppointment",
					summary: "Agenda um compromisso",
					body: appointmentDetails.extend({ when }),
					response: { 201: appointmentDetail, ...errorResponses },
				},
			},
			async (request, reply) =>
				reply
					.status(201)
					.send(await service.schedule(ctxOf(request), request.body)),
		);

		app.get(
			"/appointments/:id",
			{
				schema: {
					operationId: "getAppointment",
					summary: "Compromisso com histórico e choques de horário",
					params: idParams,
					response: detailResponse,
				},
			},
			(request) => service.get(ctxOf(request), request.params.id),
		);

		app.patch(
			"/appointments/:id",
			{
				schema: {
					operationId: "updateAppointment",
					summary: "Altera os dados, menos o horário",
					params: idParams,
					body: z
						.object(appointmentFields)
						.partial()
						.refine((data) => Object.keys(data).length > 0, {
							message: "Informe o que mudar.",
						}),
					response: detailResponse,
				},
			},
			(request) =>
				service.edit(ctxOf(request), request.params.id, request.body),
		);

		app.post(
			"/appointments/:id/reschedule",
			{
				schema: {
					operationId: "rescheduleAppointment",
					summary: "Remarca o compromisso",
					params: idParams,
					body: reasonBody.extend({ when }),
					response: detailResponse,
				},
			},
			(request) =>
				service.reschedule(ctxOf(request), request.params.id, request.body),
		);

		app.post(
			"/appointments/:id/confirm",
			{
				schema: {
					operationId: "confirmAppointment",
					summary: "Confirma uma proposta e põe na agenda",
					params: idParams,
					response: detailResponse,
				},
			},
			(request) => service.confirm(ctxOf(request), request.params.id),
		);

		app.post(
			"/appointments/:id/discard",
			{
				schema: {
					operationId: "discardAppointment",
					summary: "Descarta uma proposta",
					params: idParams,
					body: reasonBody,
					response: detailResponse,
				},
			},
			(request) =>
				service.discard(ctxOf(request), request.params.id, request.body.reason),
		);

		app.post(
			"/appointments/:id/cancel",
			{
				schema: {
					operationId: "cancelAppointment",
					summary: "Cancela um compromisso agendado",
					params: idParams,
					body: reasonBody,
					response: detailResponse,
				},
			},
			(request) =>
				service.cancel(ctxOf(request), request.params.id, request.body.reason),
		);

		app.post(
			"/appointments/:id/complete",
			{
				schema: {
					operationId: "completeAppointment",
					summary: "Marca o compromisso como realizado",
					params: idParams,
					response: detailResponse,
				},
			},
			(request) => service.complete(ctxOf(request), request.params.id),
		);
	};
}
