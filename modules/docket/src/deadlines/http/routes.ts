import {
	ctxOf,
	errorResponses,
	idParams,
	pageOf,
	pageQuery,
	plausibleDate,
} from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { StoredCalculation } from "../../database/schema/index.ts";
import { calculationInput } from "../core/calculate.ts";
import { calendarCoverage } from "../core/calendar-coverage.ts";
import type { ClosureService } from "../core/closure-service.ts";
import {
	type DeadlineService,
	deadlineBoard,
} from "../core/deadline-service.ts";
import type { TaskService } from "../core/task-service.ts";
import * as s from "./schemas.ts";

export function deadlineRoutes(services: {
	deadlines: DeadlineService;
	tasks: TaskService;
	closures: ClosureService;
}): FastifyPluginAsyncZod {
	const { deadlines, tasks, closures } = services;
	return async (app) => {
		app.get(
			"/",
			{
				schema: {
					operationId: "listDeadlines",
					summary: "Prazos, do que vence antes para o que vence depois",
					querystring: pageQuery.extend({
						status: s.statusList,
						caseId: z.uuid().optional(),
						noticeId: z.uuid().optional(),
						from: z.iso.date().optional(),
						to: z.iso.date().optional(),
						overdue: s.flag,
						needsReading: s.flag,
					}),
					response: { 200: pageOf(s.deadlineView), ...errorResponses },
				},
			},
			(request) => {
				const { page, pageSize, ...filter } = request.query;
				return deadlines.list(ctxOf(request), filter, { page, pageSize });
			},
		);

		app.get(
			"/board",
			{
				schema: {
					operationId: "getDeadlineBoard",
					summary:
						"Prazos vencidos, de hoje, dos próximos 7 dias, a confirmar e publicações para ler",
					response: { 200: s.board, ...errorResponses },
				},
			},
			(request) => deadlineBoard(deadlines, ctxOf(request)),
		);

		app.post(
			"/calculate",
			{
				schema: {
					operationId: "calculateDeadline",
					summary: "Calcula um prazo sem gravar",
					body: calculationInput,
					response: { 200: s.computation, ...errorResponses },
				},
			},
			async (request) =>
				(await deadlines.compute(ctxOf(request), request.body)).result,
		);

		app.post(
			"/",
			{
				schema: {
					operationId: "createDeadline",
					summary: "Cria um prazo já confirmado",
					body: s.newDeadline,
					response: { 201: s.deadlineView, ...errorResponses },
				},
			},
			async (request, reply) =>
				reply
					.status(201)
					.send(await deadlines.create(ctxOf(request), request.body)),
		);

		app.get(
			"/:id",
			{
				schema: {
					operationId: "getDeadline",
					summary: "Um prazo, com a conta e o histórico",
					params: idParams,
					response: { 200: s.deadlineDetail, ...errorResponses },
				},
			},
			async (request) => {
				const found = await deadlines.get(ctxOf(request), request.params.id);
				return { ...found, calculation: toCalculationView(found.calculation) };
			},
		);

		app.patch(
			"/:id",
			{
				schema: {
					operationId: "updateDeadline",
					summary: "Altera um prazo proposto ou em aberto",
					params: idParams,
					body: s.deadlineEdit,
					response: { 200: s.deadlineView, ...errorResponses },
				},
			},
			(request) =>
				deadlines.edit(ctxOf(request), request.params.id, request.body),
		);

		app.post(
			"/:id/confirm",
			{
				schema: {
					operationId: "confirmDeadline",
					summary: "Confirma a data de um prazo proposto",
					params: idParams,
					body: z.object({
						version: s.version,
						dueOn: plausibleDate.describe(
							"A data que a pessoa conferiu. Pode ser outra.",
						),
					}),
					response: { 200: s.deadlineView, ...errorResponses },
				},
			},
			(request) =>
				deadlines.confirm(ctxOf(request), request.params.id, request.body),
		);

		app.post(
			"/:id/complete",
			{
				schema: {
					operationId: "completeDeadline",
					summary: "Marca um prazo como cumprido",
					params: idParams,
					body: z.object({ version: s.version, note: s.reason.optional() }),
					response: { 200: s.deadlineView, ...errorResponses },
				},
			},
			(request) =>
				deadlines.complete(ctxOf(request), request.params.id, request.body),
		);

		app.post(
			"/:id/dismiss",
			{
				schema: {
					operationId: "dismissDeadline",
					summary: "Dispensa um prazo que não precisa ser cumprido",
					params: idParams,
					body: z.object({ version: s.version, reason: s.reason }),
					response: { 200: s.deadlineView, ...errorResponses },
				},
			},
			(request) =>
				deadlines.dismiss(ctxOf(request), request.params.id, request.body),
		);

		app.post(
			"/:id/reopen",
			{
				schema: {
					operationId: "reopenDeadline",
					summary: "Reabre um prazo cumprido ou dispensado",
					params: idParams,
					body: z.object({ version: s.version, reason: s.reason.optional() }),
					response: { 200: s.deadlineView, ...errorResponses },
				},
			},
			(request) =>
				deadlines.reopen(ctxOf(request), request.params.id, request.body),
		);

		app.get(
			"/tasks",
			{
				schema: {
					operationId: "listTasks",
					summary: "Tarefas do escritório",
					querystring: pageQuery.extend({
						status: z.enum(["open", "done"]).optional(),
						caseId: z.uuid().optional(),
						deadlineId: z.uuid().optional(),
						to: z.iso.date().optional(),
						overdue: s.flag,
					}),
					response: { 200: pageOf(s.taskView), ...errorResponses },
				},
			},
			(request) => {
				const { page, pageSize, ...filter } = request.query;
				return tasks.list(ctxOf(request), filter, { page, pageSize });
			},
		);

		app.post(
			"/tasks",
			{
				schema: {
					operationId: "createTask",
					summary: "Cria uma tarefa",
					body: s.newTask,
					response: { 201: s.taskView, ...errorResponses },
				},
			},
			async (request, reply) =>
				reply.status(201).send(await tasks.add(ctxOf(request), request.body)),
		);

		app.patch(
			"/tasks/:id",
			{
				schema: {
					operationId: "updateTask",
					summary: "Altera uma tarefa em aberto",
					params: idParams,
					body: s.taskEdit,
					response: { 200: s.taskView, ...errorResponses },
				},
			},
			(request) => tasks.edit(ctxOf(request), request.params.id, request.body),
		);

		app.post(
			"/tasks/:id/complete",
			{
				schema: {
					operationId: "completeTask",
					summary: "Conclui uma tarefa",
					params: idParams,
					body: z.object({ version: s.version }),
					response: { 200: s.taskView, ...errorResponses },
				},
			},
			(request) =>
				tasks.complete(ctxOf(request), request.params.id, request.body.version),
		);

		app.post(
			"/tasks/:id/reopen",
			{
				schema: {
					operationId: "reopenTask",
					summary: "Reabre uma tarefa concluída",
					params: idParams,
					body: z.object({ version: s.version }),
					response: { 200: s.taskView, ...errorResponses },
				},
			},
			(request) =>
				tasks.reopen(ctxOf(request), request.params.id, request.body.version),
		);

		app.delete(
			"/tasks/:id",
			{
				schema: {
					operationId: "deleteTask",
					summary: "Apaga uma tarefa",
					params: idParams,
					response: { 204: z.null(), ...errorResponses },
				},
			},
			async (request, reply) => {
				await tasks.remove(ctxOf(request), request.params.id);
				return reply.status(204).send(null);
			},
		);

		app.get(
			"/calendars",
			{
				schema: {
					operationId: "listCourtCalendars",
					summary: "Calendários oficiais dos tribunais e os que faltam",
					response: { 200: z.array(s.coverage), ...errorResponses },
				},
			},
			async () => calendarCoverage(),
		);

		app.get(
			"/closures",
			{
				schema: {
					operationId: "listCourtClosures",
					summary: "Feriados e suspensões cadastrados pelo escritório",
					querystring: z.object({
						courtCode: s.newClosure.shape.courtCode.optional(),
					}),
					response: { 200: z.array(s.closureView), ...errorResponses },
				},
			},
			(request) => closures.list(ctxOf(request), request.query),
		);

		app.post(
			"/closures",
			{
				schema: {
					operationId: "createCourtClosure",
					summary: "Cadastra um feriado ou suspensão de prazos",
					body: s.newClosure,
					response: { 201: s.closureView, ...errorResponses },
				},
			},
			async (request, reply) =>
				reply
					.status(201)
					.send(await closures.create(ctxOf(request), request.body)),
		);

		app.delete(
			"/closures/:id",
			{
				schema: {
					operationId: "deleteCourtClosure",
					summary: "Apaga um feriado e aponta os prazos que dependiam dele",
					params: idParams,
					response: {
						200: z.object({ affectedDeadlineIds: z.array(z.uuid()) }),
						...errorResponses,
					},
				},
			},
			(request) => closures.remove(ctxOf(request), request.params.id),
		);
	};
}

function toCalculationView(calculation: StoredCalculation | null) {
	if (!calculation) return null;
	const { input, result } = calculation;
	return {
		input: {
			...input,
			availableOn: input.availableOn ?? null,
			publishedOn: input.publishedOn ?? null,
			recess: input.recess ?? null,
			locality: input.locality ?? null,
		},
		result,
	};
}
