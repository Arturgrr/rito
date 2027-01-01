import type { FastifyRequest } from "fastify";
import { z } from "zod";
import type { RequestContext } from "./context.ts";
import { AppError } from "./errors.ts";

export type RouteAccess =
	/** Sem login. Só para saúde, configuração inicial e rotas do Better Auth. */
	| "public"
	/** Logado, mesmo sem 2FA configurado. Só para telas que configuram o próprio acesso. */
	| "session"
	/** Padrão: logado, com 2FA ativo e escritório definido. */
	| "member";

declare module "fastify" {
	interface FastifyContextConfig {
		access?: RouteAccess;
	}
	interface FastifyRequest {
		ritoContext: RequestContext | null;
	}
}

export function ctxOf(request: FastifyRequest): RequestContext {
	if (request.ritoContext) return request.ritoContext;
	throw new AppError("unauthenticated", "Entre na sua conta para continuar.");
}

export const errorBody = z
	.object({
		code: z.string(),
		message: z.string(),
		requestId: z.string(),
		details: z.record(z.string(), z.unknown()).optional(),
	})
	.meta({ id: "Error", description: "Erro padrão da API" });

/** Espalhe em `schema.response` de toda rota para documentar os erros. */
export const errorResponses = {
	"4xx": errorBody,
	"5xx": errorBody,
} as const;

export const idParams = z.object({ id: z.uuid() });

export const pageQuery = z.object({
	page: z.coerce.number().int().min(1).default(1),
	pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export function pageOf<Item extends z.ZodType>(item: Item) {
	return z.object({
		items: z.array(item),
		total: z.number().int(),
		page: z.number().int(),
		pageSize: z.number().int(),
	});
}
