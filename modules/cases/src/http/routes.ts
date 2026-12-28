import {
	caseArea,
	caseStatus,
	movement,
	movementSource,
} from "@rito/contracts";
import {
	ctxOf,
	errorResponses,
	idParams,
	pageOf,
	pageQuery,
} from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { CaseService } from "../core/case-service.ts";

/** Campo de texto que a tela pode mandar vazio: vazio e `null` são a mesma coisa. */
const optionalText = (max: number) =>
	z
		.string()
		.trim()
		.max(max)
		.transform((value) => value || null)
		.nullish();

const caseFields = z.object({
	title: z.string().trim().min(2).max(300),
	area: caseArea,
	status: caseStatus
		.exclude(["closed"])
		.optional()
		.describe("Sem informar, o caso começa como `prospect`"),
	clientIds: z.array(z.uuid()).max(50).optional(),
	opposingParty: optionalText(300),
	description: optionalText(20_000),
	urgencyNotes: optionalText(2000),
});

const instance = z.enum(["first", "second", "superior"]);

const proceedingFields = z.object({
	instance: instance.nullish(),
	proceedingClass: optionalText(200),
	courtUnit: optionalText(200),
	sealed: z.boolean().optional().describe("Segredo de justiça"),
});

const proceedingView = z.object({
	id: z.uuid(),
	caseId: z.uuid(),
	cnjNumber: z.string().describe("20 dígitos, sem pontuação"),
	courtCode: z.string(),
	sealed: z.boolean(),
	monitored: z.boolean(),
});
const proceedingDetail = proceedingView.extend({
	instance: instance.nullable(),
	proceedingClass: z.string().nullable(),
	courtUnit: z.string().nullable(),
	createdAt: z.iso.datetime(),
});

const caseListItem = z.object({
	id: z.uuid(),
	title: z.string(),
	area: caseArea,
	status: caseStatus,
	clientIds: z.array(z.uuid()),
	clients: z.array(
		z.object({
			id: z.uuid(),
			name: z
				.string()
				.nullable()
				.describe("Vazio se o cadastro de clientes estiver fora do ar"),
		}),
	),
	proceedings: z.array(proceedingView),
	opposingParty: z.string().nullable(),
	urgencyNotes: z.string().nullable(),
	visibleToAgents: z.boolean().describe("Agentes de IA enxergam este caso"),
	updatedAt: z.iso.datetime(),
});

const caseDetail = caseListItem.extend({
	proceedings: z.array(proceedingDetail),
	description: z.string().nullable(),
	agentAccess: z.enum(["default", "released", "blocked"]),
	closedAt: z.iso.datetime().nullable(),
	createdAt: z.iso.datetime(),
});

const noteView = z.object({
	id: z.uuid(),
	occurredAt: z.iso.datetime(),
	body: z.string(),
	writtenByAi: z.boolean(),
	authorUserId: z
		.uuid()
		.describe("Quem escreveu ou, se foi uma IA, a pessoa que a conectou"),
});

const movementView = z.object({
	id: z.uuid(),
	proceedingId: z.uuid(),
	source: movementSource,
	occurredAt: z.iso.datetime(),
	code: z.number().int().nullable(),
	title: z.string(),
	detail: z.string().nullable(),
});

const timelineEntry = z.discriminatedUnion("kind", [
	noteView.extend({ kind: z.literal("note") }),
	movementView.extend({ kind: z.literal("movement") }),
]);

export function casesRoutes(service: CaseService): FastifyPluginAsyncZod {
	const { proceedings } = service;
	return async (app) => {
		app.get(
			"/",
			{
				schema: {
					operationId: "listCases",
					summary:
						"Lista e busca casos por título, parte, cliente ou número do processo",
					querystring: pageQuery.extend({
						q: z.string().trim().max(200).optional(),
						status: caseStatus.optional(),
						area: caseArea.optional(),
						clientId: z.uuid().optional(),
					}),
					response: { 200: pageOf(caseListItem), ...errorResponses },
				},
			},
			(request) => {
				const { q, ...filter } = request.query;
				return service.list(ctxOf(request), { ...filter, query: q });
			},
		);

		app.post(
			"/",
			{
				schema: {
					operationId: "createCase",
					summary: "Abre um caso",
					body: caseFields,
					response: { 201: caseDetail, ...errorResponses },
				},
			},
			async (request, reply) =>
				reply
					.status(201)
					.send(await service.create(ctxOf(request), request.body)),
		);

		app.get(
			"/:id",
			{
				schema: {
					operationId: "getCase",
					summary: "Detalhe de um caso, com os processos",
					params: idParams,
					response: { 200: caseDetail, ...errorResponses },
				},
			},
			(request) => service.get(ctxOf(request), request.params.id),
		);

		app.patch(
			"/:id",
			{
				schema: {
					operationId: "updateCase",
					summary: "Altera os dados de um caso",
					params: idParams,
					body: caseFields.partial(),
					response: { 200: caseDetail, ...errorResponses },
				},
			},
			(request) =>
				service.update(ctxOf(request), request.params.id, request.body),
		);

		app.post(
			"/:id/close",
			{
				schema: {
					operationId: "closeCase",
					summary: "Encerra um caso. Os processos continuam monitorados",
					params: idParams,
					response: { 200: caseDetail, ...errorResponses },
				},
			},
			(request) => service.close(ctxOf(request), request.params.id),
		);

		app.post(
			"/:id/reopen",
			{
				schema: {
					operationId: "reopenCase",
					summary: "Reabre um caso encerrado",
					params: idParams,
					response: { 200: caseDetail, ...errorResponses },
				},
			},
			(request) => service.reopen(ctxOf(request), request.params.id),
		);

		app.put(
			"/:id/agent-access",
			{
				schema: {
					operationId: "setCaseAgentAccess",
					summary: "Libera ou esconde um caso dos agentes de IA",
					params: idParams,
					body: z.object({ allowed: z.boolean() }),
					response: { 200: caseDetail, ...errorResponses },
				},
			},
			(request) =>
				service.setAgentAccess(
					ctxOf(request),
					request.params.id,
					request.body.allowed,
				),
		);

		app.get(
			"/:id/timeline",
			{
				schema: {
					operationId: "getCaseTimeline",
					summary:
						"Anotações e andamentos de um caso, do mais novo ao mais antigo",
					params: idParams,
					querystring: pageQuery,
					response: { 200: pageOf(timelineEntry), ...errorResponses },
				},
			},
			(request) =>
				service.timeline(ctxOf(request), request.params.id, request.query),
		);

		app.post(
			"/:id/notes",
			{
				schema: {
					operationId: "addCaseNote",
					summary: "Anota no caso. Anotação não é alterada nem apagada",
					params: idParams,
					body: z.object({ body: z.string().trim().min(1).max(10_000) }),
					response: { 201: noteView, ...errorResponses },
				},
			},
			async (request, reply) =>
				reply
					.status(201)
					.send(
						await service.addNote(
							ctxOf(request),
							request.params.id,
							request.body.body,
						),
					),
		);

		app.post(
			"/:id/proceedings",
			{
				schema: {
					operationId: "registerProceeding",
					summary: "Cadastra o processo no caso e começa a monitorar",
					params: idParams,
					body: proceedingFields.extend({
						cnjNumber: z
							.string()
							.trim()
							.min(20)
							.max(40)
							.describe("Número CNJ, com ou sem pontuação"),
					}),
					response: { 201: proceedingDetail, ...errorResponses },
				},
			},
			async (request, reply) =>
				reply
					.status(201)
					.send(
						await proceedings.register(
							ctxOf(request),
							request.params.id,
							request.body,
						),
					),
		);

		app.patch(
			"/proceedings/:id",
			{
				schema: {
					operationId: "updateProceeding",
					summary:
						"Altera um processo, o segredo de justiça ou o monitoramento",
					params: idParams,
					body: proceedingFields.extend({ monitored: z.boolean().optional() }),
					response: { 200: proceedingDetail, ...errorResponses },
				},
			},
			(request) =>
				proceedings.update(ctxOf(request), request.params.id, request.body),
		);

		app.post(
			"/proceedings/:id/move",
			{
				schema: {
					operationId: "moveProceeding",
					summary:
						"Passa para outro caso um processo cadastrado no caso errado",
					params: idParams,
					body: z.object({ caseId: z.uuid() }),
					response: { 200: proceedingDetail, ...errorResponses },
				},
			},
			(request) =>
				proceedings.move(
					ctxOf(request),
					request.params.id,
					request.body.caseId,
				),
		);

		app.delete(
			"/proceedings/:id",
			{
				schema: {
					operationId: "removeProceeding",
					summary:
						"Remove um processo cadastrado errado, se não tiver andamentos",
					params: idParams,
					response: { 204: z.null(), ...errorResponses },
				},
			},
			async (request, reply) => {
				await proceedings.remove(ctxOf(request), request.params.id);
				return reply.status(204).send(null);
			},
		);

		app.get(
			"/proceedings/:id/movements",
			{
				schema: {
					operationId: "listProceedingMovements",
					summary: "Andamentos de um processo, do mais novo ao mais antigo",
					params: idParams,
					querystring: pageQuery,
					response: { 200: pageOf(movementView), ...errorResponses },
				},
			},
			(request) =>
				proceedings.listMovements(
					ctxOf(request),
					request.params.id,
					request.query,
				),
		);

		app.post(
			"/proceedings/:id/movements",
			{
				schema: {
					operationId: "addManualMovement",
					summary: "Inclui à mão um andamento visto fora do Rito",
					params: idParams,
					body: z.object({
						occurredAt: movement.shape.occurredAt,
						title: z.string().trim().min(2).max(500),
						detail: optionalText(20_000),
					}),
					response: { 204: z.null(), ...errorResponses },
				},
			},
			async (request, reply) => {
				const { detail = null, ...data } = request.body;
				await proceedings.addManualMovement(ctxOf(request), request.params.id, {
					...data,
					detail,
				});
				return reply.status(204).send(null);
			},
		);
	};
}
