import {
	ctxOf,
	errorResponses,
	idParams,
	pageOf,
	pageQuery,
} from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { NotificationsService } from "../core/notifications.ts";
import {
	ALERT_CATEGORIES,
	DELIVERY_STATUS,
	PREFERENCE_CATEGORIES,
} from "../database/schema/index.ts";

const preferenceCategory = z.enum(PREFERENCE_CATEGORIES);
const channels = z.object({
	inApp: z.boolean(),
	email: z.boolean(),
	push: z.boolean(),
});
const queryFlag = z
	.enum(["true", "false"])
	.default("false")
	.transform((value) => value === "true");
const noContent = { 204: z.null(), ...errorResponses };

const notificationView = z.object({
	id: z.uuid(),
	category: z.enum(ALERT_CATEGORIES),
	title: z.string(),
	body: z.string().nullable(),
	/** Tela do Rito para abrir. */
	path: z.string(),
	readAt: z.string().nullable(),
	createdAt: z.string(),
});

const deliveryView = z.object({
	id: z.uuid(),
	channel: z.enum(["email", "push"]),
	title: z.string(),
	status: z.enum(DELIVERY_STATUS),
	attempts: z.number().int(),
	lastError: z.string().nullable(),
	willRetry: z.boolean(),
	createdAt: z.string(),
	sentAt: z.string().nullable(),
});

/** Chaves geradas pelo navegador: ponto P-256 (65 bytes) e segredo (16 bytes), em base64url. */
const pushTarget = z.object({
	endpoint: z.url().max(2000),
	p256dh: z.string().regex(/^B[A-Za-z0-9_-]{86}$/),
	auth: z.string().regex(/^[A-Za-z0-9_-]{22}$/),
});

export function notificationsRoutes(
	service: NotificationsService,
): FastifyPluginAsyncZod {
	const { inbox, preferences, push } = service;
	return async (app) => {
		app.get(
			"/",
			{
				schema: {
					operationId: "listNotifications",
					summary: "Avisos da pessoa conectada",
					querystring: pageQuery.extend({ unreadOnly: queryFlag }),
					response: { 200: pageOf(notificationView), ...errorResponses },
				},
			},
			(request) => inbox.list(ctxOf(request), request.query),
		);

		app.get(
			"/unread-count",
			{
				schema: {
					operationId: "getUnreadNotificationCount",
					summary: "Quantidade de avisos não lidos",
					response: {
						200: z.object({ unread: z.number().int() }),
						...errorResponses,
					},
				},
			},
			(request) => inbox.unreadCount(ctxOf(request)),
		);

		app.post(
			"/:id/read",
			{
				schema: {
					operationId: "markNotificationRead",
					summary: "Marca um aviso como lido",
					params: idParams,
					response: noContent,
				},
			},
			async (request, reply) => {
				await inbox.markRead(ctxOf(request), request.params.id);
				return reply.status(204).send(null);
			},
		);

		app.post(
			"/read-all",
			{
				schema: {
					operationId: "markAllNotificationsRead",
					summary:
						"Marca como lidos os avisos até o mais novo que a tela mostrou",
					body: z.object({ lastSeenId: z.uuid() }),
					response: noContent,
				},
			},
			async (request, reply) => {
				await inbox.markAllRead(ctxOf(request), request.body.lastSeenId);
				return reply.status(204).send(null);
			},
		);

		app.get(
			"/deliveries",
			{
				schema: {
					operationId: "listNotificationDeliveries",
					summary: "Envios por e-mail e push, com as falhas",
					querystring: pageQuery.extend({ failedOnly: queryFlag }),
					response: { 200: pageOf(deliveryView), ...errorResponses },
				},
			},
			(request) => inbox.listDeliveries(ctxOf(request), request.query),
		);

		app.get(
			"/channels",
			{
				schema: {
					operationId: "getNotificationChannels",
					summary: "Quais canais o servidor tem configurados",
					response: {
						200: z.object({ email: z.boolean(), push: z.boolean() }),
						...errorResponses,
					},
				},
			},
			async () => service.channels(),
		);

		app.get(
			"/preferences",
			{
				schema: {
					operationId: "listNotificationPreferences",
					summary: "Canais escolhidos para cada tipo de aviso",
					response: {
						200: z.array(
							channels.extend({
								category: preferenceCategory,
								inAppLocked: z.boolean(),
							}),
						),
						...errorResponses,
					},
				},
			},
			(request) => preferences.list(ctxOf(request)),
		);

		app.put(
			"/preferences/:category",
			{
				schema: {
					operationId: "updateNotificationPreference",
					summary: "Escolhe os canais de um tipo de aviso",
					params: z.object({ category: preferenceCategory }),
					body: channels,
					response: noContent,
				},
			},
			async (request, reply) => {
				await preferences.update(
					ctxOf(request),
					request.params.category,
					request.body,
				);
				return reply.status(204).send(null);
			},
		);

		app.get(
			"/push/public-key",
			{
				schema: {
					operationId: "getPushPublicKey",
					summary: "Chave pública para ativar o push; nula se não configurado",
					response: {
						200: z.object({ publicKey: z.string().nullable() }),
						...errorResponses,
					},
				},
			},
			async () => push.publicKey(),
		);

		app.post(
			"/push/subscriptions",
			{
				schema: {
					operationId: "addPushSubscription",
					summary: "Ativa o push neste navegador",
					body: pushTarget,
					response: noContent,
				},
			},
			async (request, reply) => {
				await push.subscribe(ctxOf(request), request.body);
				return reply.status(204).send(null);
			},
		);

		app.get(
			"/push/subscriptions",
			{
				schema: {
					operationId: "listPushSubscriptions",
					summary: "Aparelhos da pessoa conectada que recebem push",
					response: {
						200: z.array(
							z.object({
								id: z.uuid(),
								endpointHash: z
									.string()
									.describe(
										"SHA-256 do `endpoint` da inscrição, em hexadecimal, para a tela achar este aparelho.",
									),
								service: z.string().nullable(),
								createdAt: z.string(),
							}),
						),
						...errorResponses,
					},
				},
			},
			(request) => push.listDevices(ctxOf(request)),
		);

		app.delete(
			"/push/subscriptions/:id",
			{
				schema: {
					operationId: "removePushDevice",
					summary: "Desativa o push em outro aparelho",
					params: idParams,
					response: noContent,
				},
			},
			async (request, reply) => {
				await push.removeDevice(ctxOf(request), request.params.id);
				return reply.status(204).send(null);
			},
		);

		app.delete(
			"/push/subscriptions",
			{
				schema: {
					operationId: "removePushSubscription",
					summary: "Desativa o push neste navegador",
					querystring: z.object({ endpoint: z.url().max(2000) }),
					response: noContent,
				},
			},
			async (request, reply) => {
				await push.unsubscribe(ctxOf(request), request.query.endpoint);
				return reply.status(204).send(null);
			},
		);
	};
}
