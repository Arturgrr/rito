import { keepPreviousData, queryOptions } from "@tanstack/react-query";
import { z } from "zod";
import { ApiError, api, unwrap } from "@/lib/api.ts";

/** Tudo de clientes. O nome do cliente aparece também nos casos: ao alterar, invalide os dois. */
export const clientsKey = ["clients"] as const;

export const ARCHIVE_FILTERS = [
	{ value: "ativos", label: "Ativos" },
	{ value: "arquivados", label: "Arquivados" },
	{ value: "todos", label: "Todos" },
] as const;
export type ArchiveFilter = (typeof ARCHIVE_FILTERS)[number]["value"];

const archivedParam = {
	ativos: "active",
	arquivados: "archived",
	todos: "all",
} as const;

export const clientsQuery = (filter: {
	text: string;
	archive: ArchiveFilter;
	page: number;
}) =>
	queryOptions({
		queryKey: [...clientsKey, "list", filter],
		queryFn: ({ signal }) =>
			unwrap(
				api.GET("/clients/", {
					params: {
						query: {
							q: filter.text || undefined,
							archived: archivedParam[filter.archive],
							page: filter.page,
						},
					},
					signal,
				}),
			),
		placeholderData: keepPreviousData,
	});

const getClient = (id: string, signal?: AbortSignal) =>
	unwrap(
		api.GET("/clients/{id}", {
			params: { path: { id } },
			...(signal ? { signal } : {}),
		}),
	);

export const clientQuery = (id: string) =>
	queryOptions({
		queryKey: [...clientsKey, "detail", id],
		queryFn: ({ signal }) => getClient(id, signal),
	});

export type Client = Awaited<ReturnType<typeof getClient>>;
export type Contact = Client["contacts"][number];
export type ClientKind = Client["kind"];

const duplicateDetails = z.object({ clientId: z.uuid() });
const fieldDetails = z.object({
	fields: z.array(z.object({ path: z.string(), message: z.string() })),
});

/** Quem já usa o CPF ou CNPJ digitado, se foi por isso que a API recusou. */
export function duplicatedClientId(error: unknown): string | null {
	if (!(error instanceof ApiError) || error.status !== 409) return null;
	return duplicateDetails.safeParse(error.details).data?.clientId ?? null;
}

/** Mensagem da API sobre um campo, por exemplo `fieldError(error, "/document")`. */
export function fieldError(error: unknown, path: string): string | undefined {
	if (!(error instanceof ApiError)) return undefined;
	return fieldDetails
		.safeParse(error.details)
		.data?.fields.find((field) => field.path === path)?.message;
}
