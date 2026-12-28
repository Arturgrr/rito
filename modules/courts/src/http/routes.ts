import { cnjNumber, courtCode, courtSource } from "@rito/contracts";
import {
	civilDate,
	ctxOf,
	errorResponses,
	idParams,
	notFound,
	pageOf,
	pageQuery,
	type RequestContext,
} from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { DatajudSnapshotReader, Monitor } from "../core/monitor.ts";
import {
	isDoubtful,
	type NoticeDetail,
	type NoticeService,
	toSummary,
} from "../core/notice-service.ts";
import type { NoticeRow } from "../core/notice-store.ts";
import { readThrough } from "../core/sync-status.ts";

const instant = z.iso.datetime({ offset: true });
const syncState = z.enum(["ok", "late", "failing", "never_ran"]);
const note = z
	.string()
	.trim()
	.max(2_000)
	.nullable()
	.default(null)
	.transform((value) => value || null);

/** `nothing`: nada; `readings`: só "Analisar publicação"; `suggestions`: toda sugestão que ninguém confirmou. */
const dismiss = z.enum(["nothing", "readings", "suggestions"]);

const noticeItem = z.object({
	id: z.uuid(),
	origin: z.enum(["djen", "manual"]),
	status: z.enum(["active", "cancelled"]),
	courtCode: z.string(),
	cnjNumber: z.string().nullable(),
	proceedingId: z.uuid().nullable(),
	caseId: z.uuid().nullable(),
	/** Nulo também quando não deu para consultar os casos agora. */
	caseTitle: z.string().nullable(),
	availableOn: civilDate,
	publishedOn: civilDate,
	kind: z.string(),
	court: z.string().nullable(),
	secret: z.boolean(),
	/** Veio por OAB parecida (sem a letra, ou com outro nome): peça para conferir se é da advogada. */
	ownershipDoubtful: z.boolean(),
	republicationOf: z.uuid().nullable(),
	handled: z.boolean(),
	excerpt: z.string(),
});

const noticeDetail = noticeItem.omit({ excerpt: true }).extend({
	rawNumber: z.string().nullable(),
	/** Envie de volta ao marcar como tratada. */
	version: z.number().int(),
	dateWarnings: z.array(z.string()),
	documentType: z.string().nullable(),
	className: z.string().nullable(),
	medium: z.string().nullable(),
	/** Texto puro. Exiba como texto, nunca como HTML. */
	text: z.string(),
	link: z.string().nullable(),
	handledAt: instant.nullable(),
	handledBy: z.uuid().nullable(),
	handledNote: z.string().nullable(),
	/** Uma por comunicação do tribunal; cópias idênticas do mesmo dia aparecem juntas. */
	communications: z.array(
		z.object({
			externalId: z.string(),
			certificateHash: z.string().nullable(),
			number: z.number().int().nullable(),
			link: z.string().nullable(),
			recipients: z.array(
				z.object({ name: z.string(), side: z.string().nullable() }),
			),
			lawyers: z.array(
				z.object({
					name: z.string(),
					oabNumber: z.string().nullable(),
					oabState: z.string().nullable(),
				}),
			),
			cancelled: z.boolean(),
			cancelledOn: civilDate.nullable(),
			cancelReason: z.string().nullable(),
		}),
	),
	history: z.array(
		z.object({
			action: z.enum([
				"handled",
				"unhandled",
				"linked",
				"unlinked",
				/** Chegou outra cópia depois de tratada: voltou para não tratada. */
				"copy_received",
				"rectified",
				"cancelled",
				"reactivated",
			]),
			at: instant,
			userId: z.uuid().nullable(),
			note: z.string().nullable(),
			/** O que a pessoa mandou dispensar junto, ao marcar como tratada. */
			dismiss: dismiss.nullable(),
			previous: z
				.object({
					availableOn: civilDate,
					publishedOn: civilDate,
					kind: z.string(),
					cnjNumber: z.string().nullable(),
					text: z.string(),
				})
				.nullable(),
		}),
	),
});

const queryBoolean = z
	.enum(["true", "false"])
	.transform((value) => value === "true");

const syncOverview = z.object({
	/** `proceedings_only`: sem OAB cadastrada, publicação de processo não cadastrado não aparece. */
	coverage: z.enum(["oab", "proceedings_only", "none"]),
	sources: z.array(
		z.object({
			source: courtSource,
			status: syncState,
			lastSuccessAt: instant.nullable(),
			detail: z.string().nullable(),
		}),
	),
	targets: z.array(
		z.object({
			id: z.uuid(),
			source: courtSource,
			kind: z.enum(["oab", "proceeding"]),
			/** `MG:12345` ou o número CNJ. */
			key: z.string(),
			status: syncState,
			/** Lido desde este dia. Nulo: ainda não foi lido. */
			coveredFrom: civilDate.nullable(),
			/** Último dia até onde não falta nenhum. */
			coveredThrough: civilDate.nullable(),
			/** Dias que o tribunal não entrega. Os outros continuam sendo lidos, inclusive os mais novos. */
			stuckDays: z.array(civilDate),
			lastAttemptAt: instant.nullable(),
			lastSuccessAt: instant.nullable(),
			failingSince: instant.nullable(),
			nextAttemptAt: instant,
			lastError: z.string().nullable(),
		}),
	),
	problems: z.array(
		z.object({
			id: z.uuid(),
			source: courtSource,
			/** `missing`: conhecida que o tribunal deixou de mostrar. `not_yours`: OAB com outra letra e outro nome. */
			kind: z.enum(["unreadable", "missing", "not_yours"]),
			externalKey: z.string(),
			reason: z.string(),
			raw: z.string(),
			foundAt: instant,
		}),
	),
});

const datajudView = z.object({
	proceedingId: z.uuid(),
	found: z.boolean(),
	className: z.string().nullable(),
	court: z.string().nullable(),
	secrecyLevel: z.number().int().nullable(),
	movementCount: z.number().int(),
	latestMovementAt: instant.nullable(),
	/** Data que o próprio DataJud declara. Costuma estar semanas atrás do processo real. */
	sourceUpdatedAt: instant.nullable(),
	checkedAt: instant,
});

export function courtsRoutes(input: {
	notices: NoticeService;
	monitor: Monitor;
	datajud: DatajudSnapshotReader;
}): FastifyPluginAsyncZod {
	const { notices, monitor, datajud } = input;
	return async (app) => {
		app.get(
			"/notices",
			{
				schema: {
					operationId: "listCourtNotices",
					summary: "Lista publicações, das mais novas para as mais antigas",
					querystring: pageQuery.extend({
						handled: queryBoolean.optional(),
						courtCode: courtCode.optional(),
						from: civilDate.optional(),
						to: civilDate.optional(),
						caseId: z.uuid().optional(),
						proceedingId: z.uuid().optional(),
						text: z.string().trim().min(1).max(200).optional(),
					}),
					response: { 200: pageOf(noticeItem), ...errorResponses },
				},
			},
			async (request) => {
				const ctx = ctxOf(request);
				const { page, pageSize, ...filter } = request.query;
				const { rows, total } = await notices.page(ctx, filter, {
					page,
					pageSize,
				});
				return {
					items: rows.map((row) => toItem(ctx, row)),
					total,
					page,
					pageSize,
				};
			},
		);

		app.post(
			"/notices",
			{
				schema: {
					operationId: "registerCourtNotice",
					summary: "Cadastra uma publicação achada fora das consultas",
					body: z.object({
						courtCode,
						cnjNumber: cnjNumber.nullable().default(null),
						availableOn: civilDate,
						kind: z.string().trim().min(2).max(100),
						court: z.string().trim().max(300).nullable().default(null),
						text: z.string().trim().min(10).max(500_000),
						link: z.url().max(1_000).nullable().default(null),
					}),
					response: { 201: noticeDetail, ...errorResponses },
				},
			},
			async (request, reply) => {
				const ctx = ctxOf(request);
				const id = await notices.register(ctx, request.body);
				return reply
					.status(201)
					.send(toDetail(ctx, await notices.get(ctx, id)));
			},
		);

		app.get(
			"/notices/:id",
			{
				schema: {
					operationId: "getCourtNotice",
					summary: "Publicação completa, com histórico",
					params: idParams,
					response: { 200: noticeDetail, ...errorResponses },
				},
			},
			async (request) => {
				const ctx = ctxOf(request);
				return toDetail(ctx, await notices.get(ctx, request.params.id));
			},
		);

		app.post(
			"/notices/:id/handle",
			{
				schema: {
					operationId: "markCourtNoticeHandled",
					summary: "Marca a publicação como tratada",
					params: idParams,
					body: z.object({ version: z.number().int().min(1), note, dismiss }),
					response: { 204: z.null(), ...errorResponses },
				},
			},
			async (request, reply) => {
				await notices.markHandled(
					ctxOf(request),
					request.params.id,
					request.body,
				);
				return reply.status(204).send(null);
			},
		);

		app.get(
			"/notices/handle-older",
			{
				schema: {
					operationId: "previewOlderNotices",
					summary:
						"Conta as publicações antigas não tratadas, antes de marcar todas",
					querystring: z.object({ availableThrough: civilDate }),
					response: {
						200: z.object({
							count: z.number().int(),
							firstAvailableOn: civilDate.nullable(),
							lastAvailableOn: civilDate.nullable(),
							/** Identifica as publicações contadas. Envie de volta ao marcar. */
							fingerprint: z.string(),
						}),
						...errorResponses,
					},
				},
			},
			(request) =>
				notices.previewOlder(ctxOf(request), request.query.availableThrough),
		);

		app.post(
			"/notices/handle-older",
			{
				schema: {
					operationId: "handleOlderNotices",
					summary: "Marca como tratadas todas as publicações até uma data",
					body: z.object({
						availableThrough: civilDate,
						/** O da conferência. Se algo mudou desde então, nada é marcado (409). */
						fingerprint: z.string().min(1).max(100),
						dismiss,
					}),
					response: {
						200: z.object({ handled: z.number().int() }),
						...errorResponses,
					},
				},
			},
			async (request) => ({
				handled: await notices.handleOlder(ctxOf(request), request.body),
			}),
		);

		app.post(
			"/notices/:id/unhandle",
			{
				schema: {
					operationId: "markCourtNoticeUnhandled",
					summary: "Volta a publicação para não tratada",
					params: idParams,
					body: z.object({ note }),
					response: { 204: z.null(), ...errorResponses },
				},
			},
			async (request, reply) => {
				await notices.markUnhandled(
					ctxOf(request),
					request.params.id,
					request.body.note,
				);
				return reply.status(204).send(null);
			},
		);

		app.put(
			"/notices/:id/link",
			{
				schema: {
					operationId: "linkCourtNotice",
					summary: "Vincula a publicação a um caso ou processo, ou desvincula",
					params: idParams,
					body: z.object({
						caseId: z.uuid().nullable(),
						proceedingId: z.uuid().nullable().default(null),
					}),
					response: { 204: z.null(), ...errorResponses },
				},
			},
			async (request, reply) => {
				await notices.link(ctxOf(request), request.params.id, request.body);
				return reply.status(204).send(null);
			},
		);

		app.get(
			"/sync",
			{
				schema: {
					operationId: "getCourtSyncStatus",
					summary: "Situação das consultas aos tribunais",
					response: { 200: syncOverview, ...errorResponses },
				},
			},
			async (request) => {
				const details = await monitor.details(ctxOf(request));
				return {
					coverage: details.coverage,
					sources: details.sources.map(
						({ source, status, lastSuccessAt, detail }) => ({
							source,
							status,
							lastSuccessAt,
							detail,
						}),
					),
					targets: details.targets.map((target) => ({
						id: target.id,
						source: target.source,
						kind: target.targetKind,
						key: target.targetKey,
						status: target.status,
						coveredFrom: target.coveredFrom,
						coveredThrough: readThrough(target),
						stuckDays: target.stuckDays.toSorted(),
						lastAttemptAt: iso(target.lastAttemptAt),
						lastSuccessAt: iso(target.lastSuccessAt),
						failingSince: iso(target.failingSince),
						nextAttemptAt: target.nextAttemptAt.toISOString(),
						lastError: target.lastError,
					})),
					problems: details.problems.map((problem) => ({
						id: problem.id,
						source: problem.source,
						kind: problem.kind,
						externalKey: problem.externalKey,
						reason: problem.reason,
						raw: problem.raw,
						foundAt: problem.foundAt.toISOString(),
					})),
				};
			},
		);

		app.post(
			"/sync",
			{
				schema: {
					operationId: "syncCourtsNow",
					summary: "Pede uma consulta aos tribunais agora",
					response: {
						202: z.object({ queued: z.literal(true) }),
						...errorResponses,
					},
				},
			},
			async (request, reply) => {
				await monitor.requestSync(ctxOf(request));
				return reply.status(202).send({ queued: true });
			},
		);

		app.post(
			"/sync/problems/:id/resolve",
			{
				schema: {
					operationId: "resolveCourtSyncProblem",
					summary: "Diz que uma pessoa conferiu uma pendência das consultas",
					params: idParams,
					response: { 204: z.null(), ...errorResponses },
				},
			},
			async (request, reply) => {
				await monitor.resolveProblem(ctxOf(request), request.params.id);
				return reply.status(204).send(null);
			},
		);

		app.get(
			"/datajud/:id",
			{
				schema: {
					operationId: "getDatajudSnapshot",
					summary: "O que o DataJud sabe de um processo, e de quando é o dado",
					params: idParams,
					response: { 200: datajudView, ...errorResponses },
				},
			},
			async (request) => {
				const row = await datajud(ctxOf(request), request.params.id);
				if (!row) throw notFound("Consulta deste processo ao DataJud");
				return {
					...row,
					latestMovementAt: iso(row.latestMovementAt),
					sourceUpdatedAt: iso(row.sourceUpdatedAt),
					checkedAt: row.checkedAt.toISOString(),
				};
			},
		);
	};
}

const iso = (date: Date | null) => date?.toISOString() ?? null;

function toItem(
	ctx: RequestContext,
	{ notice: row, caseTitle }: { notice: NoticeRow; caseTitle: string | null },
) {
	return {
		...toSummary(ctx, row),
		caseTitle,
		origin: row.origin,
		status: row.status,
		proceedingId: row.proceedingId,
		court: row.court,
		secret: row.secret,
		ownershipDoubtful: isDoubtful(row),
		republicationOf: row.republicationOf,
	};
}

function toDetail(
	ctx: RequestContext,
	{ notice, caseTitle, communications, history }: NoticeDetail,
): z.input<typeof noticeDetail> {
	return {
		...toItem(ctx, { notice, caseTitle }),
		rawNumber: notice.rawNumber,
		version: notice.version,
		dateWarnings: notice.dateWarnings,
		documentType: notice.documentType,
		className: notice.className,
		medium: notice.medium,
		text: notice.text,
		link: notice.link,
		handledAt: iso(notice.handledAt),
		handledBy: notice.handledBy,
		handledNote: notice.handledNote,
		communications,
		history: history.map((entry) => ({
			action: entry.action,
			at: entry.createdAt.toISOString(),
			userId: entry.userId,
			note: entry.note,
			dismiss: entry.dismiss,
			previous: entry.previous,
		})),
	};
}
