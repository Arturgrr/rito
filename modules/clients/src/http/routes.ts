import { clientKind } from "@rito/contracts";
import {
	ctxOf,
	errorResponses,
	idParams,
	pageOf,
	pageQuery,
} from "@rito/module-kit";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { ClientService } from "../core/client-service.ts";

/** Campo de texto que a tela pode mandar vazio: vazio e `null` são a mesma coisa. */
const optionalText = (max: number) =>
	z
		.string()
		.trim()
		.max(max)
		.transform((value) => value || null)
		.nullish();
const optionalEmail = z
	.union([z.email().max(200), z.literal("").transform(() => null)])
	.nullish();

const clientFields = z.object({
	kind: clientKind,
	name: z.string().trim().min(2).max(200),
	document: optionalText(20).describe("CPF ou CNPJ, com ou sem pontuação"),
	identityCard: optionalText(40),
	nationality: optionalText(60),
	maritalStatus: optionalText(60),
	occupation: optionalText(120),
	email: optionalEmail,
	phone: optionalText(40),
	address: optionalText(500),
	notes: optionalText(5000),
});

const contactFields = z.object({
	name: z.string().trim().min(2).max(200),
	relationship: optionalText(100),
	phone: optionalText(40),
	email: optionalEmail,
	notes: optionalText(1000),
});

const contactView = z.object({
	id: z.uuid(),
	name: z.string(),
	relationship: z.string().nullable(),
	phone: z.string().nullable(),
	email: z.string().nullable(),
	notes: z.string().nullable(),
});

const clientListItem = z.object({
	id: z.uuid(),
	kind: clientKind,
	name: z.string(),
	maskedDocument: z.string().nullable(),
	archived: z.boolean(),
	email: z.string().nullable(),
	phone: z.string().nullable(),
});

const clientDetail = z.object({
	id: z.uuid(),
	kind: clientKind,
	name: z.string(),
	document: z.string().nullable().describe("CPF ou CNPJ sem pontuação"),
	identityCard: z.string().nullable(),
	nationality: z.string().nullable(),
	maritalStatus: z.string().nullable(),
	occupation: z.string().nullable(),
	email: z.string().nullable(),
	phone: z.string().nullable(),
	address: z.string().nullable(),
	notes: z.string().nullable(),
	archivedAt: z.iso.datetime().nullable(),
	createdAt: z.iso.datetime(),
	updatedAt: z.iso.datetime(),
	contacts: z.array(contactView),
});

const contactParams = idParams.extend({ contactId: z.uuid() });

export function clientsRoutes(service: ClientService): FastifyPluginAsyncZod {
	return async (app) => {
		app.get(
			"/",
			{
				schema: {
					operationId: "listClients",
					summary: "Lista e busca clientes por nome, CPF ou CNPJ",
					querystring: pageQuery.extend({
						q: z.string().trim().max(200).optional(),
						archived: z.enum(["active", "archived", "all"]).default("active"),
					}),
					response: { 200: pageOf(clientListItem), ...errorResponses },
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
					operationId: "createClient",
					summary: "Cadastra um cliente",
					body: clientFields,
					response: { 201: clientDetail, ...errorResponses },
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
					operationId: "getClient",
					summary: "Cadastro completo de um cliente",
					params: idParams,
					response: { 200: clientDetail, ...errorResponses },
				},
			},
			(request) => service.get(ctxOf(request), request.params.id),
		);

		app.patch(
			"/:id",
			{
				schema: {
					operationId: "updateClient",
					summary: "Altera o cadastro de um cliente",
					params: idParams,
					body: clientFields.partial(),
					response: { 200: clientDetail, ...errorResponses },
				},
			},
			(request) =>
				service.update(ctxOf(request), request.params.id, request.body),
		);

		app.post(
			"/:id/archive",
			{
				schema: {
					operationId: "archiveClient",
					summary: "Arquiva um cliente",
					params: idParams,
					response: { 200: clientDetail, ...errorResponses },
				},
			},
			(request) => service.archive(ctxOf(request), request.params.id),
		);

		app.post(
			"/:id/unarchive",
			{
				schema: {
					operationId: "unarchiveClient",
					summary: "Tira um cliente do arquivo",
					params: idParams,
					response: { 200: clientDetail, ...errorResponses },
				},
			},
			(request) => service.unarchive(ctxOf(request), request.params.id),
		);

		app.post(
			"/:id/contacts",
			{
				schema: {
					operationId: "addClientContact",
					summary: "Adiciona um contato ao cliente",
					params: idParams,
					body: contactFields,
					response: { 201: contactView, ...errorResponses },
				},
			},
			async (request, reply) =>
				reply
					.status(201)
					.send(
						await service.addContact(
							ctxOf(request),
							request.params.id,
							request.body,
						),
					),
		);

		app.put(
			"/:id/contacts/:contactId",
			{
				schema: {
					operationId: "updateClientContact",
					summary: "Substitui os dados de um contato",
					params: contactParams,
					body: contactFields,
					response: { 200: contactView, ...errorResponses },
				},
			},
			(request) =>
				service.updateContact(
					ctxOf(request),
					request.params.id,
					request.params.contactId,
					request.body,
				),
		);

		app.delete(
			"/:id/contacts/:contactId",
			{
				schema: {
					operationId: "removeClientContact",
					summary: "Remove um contato do cliente",
					params: contactParams,
					response: { 204: z.null(), ...errorResponses },
				},
			},
			async (request, reply) => {
				await service.removeContact(
					ctxOf(request),
					request.params.id,
					request.params.contactId,
				);
				return reply.status(204).send(null);
			},
		);
	};
}
