import { brazilianState, oabRegistration } from "@rito/contracts";
import { AppError, ctxOf, errorResponses, idParams } from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { IdentityService } from "../core/identity-service.ts";
import type { SessionResolver } from "../index.ts";

const me = z.object({
	user: z.object({ id: z.uuid(), name: z.string(), email: z.email() }),
	tenant: z.object({ id: z.uuid(), name: z.string() }).nullable(),
	role: z.enum(["owner", "admin", "member"]).nullable(),
	twoFactorEnabled: z.boolean(),
	/** Sem provedor de e-mail, avisos e recuperação de senha não chegam. */
	emailConfigured: z.boolean(),
});

const memberView = z.object({
	userId: z.uuid(),
	name: z.string(),
	email: z.string(),
	role: z.enum(["owner", "admin", "member"]),
});

const agentConnection = z.object({
	clientId: z.string(),
	name: z.string(),
	scopes: z.array(z.string()),
	connectedAt: z.string().nullable(),
});

const oabInput = z.object({
	lawyerName: z.string().trim().min(3).max(200),
	number: z
		.string()
		.trim()
		.toUpperCase()
		.transform((value) => value.replace(/[.\s-]/g, "").replace(/^0+/, ""))
		.pipe(oabRegistration.shape.number),
	state: brazilianState,
});

export function identityRoutes(
	service: IdentityService,
	resolveSession: SessionResolver,
	emailConfigured: boolean,
): FastifyPluginAsyncZod {
	return async (app) => {
		app.get(
			"/setup",
			{
				config: { access: "public" },
				schema: {
					operationId: "getSetupStatus",
					summary: "Diz se falta a configuração inicial",
					response: {
						200: z.object({ needed: z.boolean() }),
						...errorResponses,
					},
				},
			},
			() => service.setupStatus(),
		);

		app.post(
			"/setup",
			{
				config: {
					access: "public",
					rateLimit: { max: 5, timeWindow: "1 minute" },
				},
				schema: {
					operationId: "runSetup",
					summary: "Cria o primeiro usuário e o escritório",
					body: z.object({
						setupToken: z.string().min(1).max(200),
						officeName: z.string().trim().min(2).max(200),
						name: z.string().trim().min(2).max(200),
						email: z.email().max(200),
						password: z.string().min(12).max(200),
					}),
					response: { 204: z.null(), ...errorResponses },
				},
			},
			async (request, reply) => {
				await service.setup(request.body);
				return reply.status(204).send(null);
			},
		);

		app.get(
			"/me",
			{
				config: { access: "session" },
				schema: {
					operationId: "getMe",
					summary: "Usuário conectado",
					response: { 200: me, ...errorResponses },
				},
			},
			async (request) => {
				const session = await resolveSession(request.headers);
				if (!session) {
					throw new AppError(
						"unauthenticated",
						"Entre na sua conta para continuar.",
					);
				}
				return {
					user: session.user,
					tenant: session.membership
						? {
								id: session.membership.tenantId,
								name: session.membership.tenantName,
							}
						: null,
					role: session.membership?.role ?? null,
					twoFactorEnabled: session.twoFactorEnabled,
					emailConfigured,
				};
			},
		);

		app.get(
			"/members",
			{
				schema: {
					operationId: "listMembers",
					summary: "Pessoas do escritório",
					response: { 200: z.array(memberView), ...errorResponses },
				},
			},
			(request) => service.api.listMembers(ctxOf(request)),
		);

		app.get(
			"/oab-registrations",
			{
				schema: {
					operationId: "listOabRegistrations",
					summary: "OABs monitoradas no DJEN",
					response: { 200: z.array(oabRegistration), ...errorResponses },
				},
			},
			(request) => service.api.listOabRegistrations(ctxOf(request)),
		);

		app.post(
			"/oab-registrations",
			{
				schema: {
					operationId: "addOabRegistration",
					summary: "Passa a monitorar uma OAB",
					body: oabInput,
					response: { 201: oabRegistration, ...errorResponses },
				},
			},
			async (request, reply) =>
				reply
					.status(201)
					.send(await service.addOabRegistration(ctxOf(request), request.body)),
		);

		app.delete(
			"/oab-registrations/:id",
			{
				schema: {
					operationId: "removeOabRegistration",
					summary: "Deixa de monitorar uma OAB",
					params: idParams,
					response: { 204: z.null(), ...errorResponses },
				},
			},
			async (request, reply) => {
				await service.removeOabRegistration(ctxOf(request), request.params.id);
				return reply.status(204).send(null);
			},
		);

		app.get(
			"/agent-connections",
			{
				schema: {
					operationId: "listAgentConnections",
					summary: "Agentes de IA autorizados pelo usuário",
					response: { 200: z.array(agentConnection), ...errorResponses },
				},
			},
			(request) => service.listAgentConnections(ctxOf(request)),
		);

		app.delete(
			"/agent-connections",
			{
				schema: {
					operationId: "revokeAgentConnection",
					summary: "Revoga o acesso de um agente de IA",
					// O identificador pode ser uma URL, então vai na consulta e não no caminho.
					querystring: z.object({ clientId: z.string().min(1).max(2000) }),
					response: { 204: z.null(), ...errorResponses },
				},
			},
			async (request, reply) => {
				await service.revokeAgentConnection(
					ctxOf(request),
					request.query.clientId,
				);
				return reply.status(204).send(null);
			},
		);
	};
}
