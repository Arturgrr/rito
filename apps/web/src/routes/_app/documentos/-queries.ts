import { keepPreviousData, queryOptions } from "@tanstack/react-query";
import { api, unwrap } from "@/lib/api.ts";

export type DocumentStatus = "draft" | "approved" | "filed";

export const documentsQuery = (filter: {
	page: number;
	query?: string | undefined;
	status?: DocumentStatus | undefined;
	caseId?: string | undefined;
}) =>
	queryOptions({
		queryKey: ["documents", "list", filter],
		queryFn: ({ signal }) =>
			unwrap(api.GET("/documents/", { params: { query: filter }, signal })),
		placeholderData: keepPreviousData,
	});

export const documentQuery = (id: string) =>
	queryOptions({
		queryKey: ["documents", "detail", id],
		queryFn: ({ signal }) =>
			unwrap(api.GET("/documents/{id}", { params: { path: { id } }, signal })),
	});

export type DocumentWithContent = Awaited<
	ReturnType<NonNullable<ReturnType<typeof documentQuery>["queryFn"]>>
>;
export type DocumentDetails = DocumentWithContent["document"];
export type DocumentKind = DocumentDetails["kind"];
export type Version = DocumentDetails["latestVersion"];

export const versionsQuery = (id: string) =>
	queryOptions({
		queryKey: ["documents", "versions", id],
		queryFn: ({ signal }) =>
			unwrap(
				api.GET("/documents/{id}/versions", {
					params: { path: { id } },
					signal,
				}),
			),
	});

/** O texto de uma versão nunca muda. */
export const versionQuery = (id: string, number: number) =>
	queryOptions({
		queryKey: ["documents", "version", id, number],
		queryFn: ({ signal }) =>
			unwrap(
				api.GET("/documents/{id}/versions/{number}", {
					params: { path: { id, number } },
					signal,
				}),
			),
		staleTime: Number.POSITIVE_INFINITY,
	});

/** Já os dados preenchidos mudam junto com o cadastro do cliente, por isso não fica guardada. */
export const previewQuery = (id: string, version: number) =>
	queryOptions({
		queryKey: ["documents", "preview", id, version],
		queryFn: ({ signal }) =>
			unwrap(
				api.GET("/documents/{id}/preview", {
					params: { path: { id }, query: { version } },
					signal,
				}),
			),
		staleTime: 0,
	});

/** O texto como está na tela, ainda não salvo, já com os dados do caso e do cliente. */
export const textPreviewQuery = (
	content: string,
	{
		caseId,
		clientId,
		proceedingId,
		oabRegistrationId,
	}: Pick<
		DocumentDetails,
		"caseId" | "clientId" | "proceedingId" | "oabRegistrationId"
	>,
) => {
	const body = { content, caseId, clientId, proceedingId, oabRegistrationId };
	return queryOptions({
		queryKey: ["documents", "text-preview", body],
		queryFn: ({ signal }) =>
			unwrap(api.POST("/documents/preview", { body, signal })),
		placeholderData: keepPreviousData,
		staleTime: 0,
		// Uma cópia do documento por pausa na digitação: não precisa ficar na memória.
		gcTime: 0,
	});
};

export const fieldsQuery = queryOptions({
	queryKey: ["documents", "fields"],
	queryFn: ({ signal }) => unwrap(api.GET("/documents/fields", { signal })),
	staleTime: Number.POSITIVE_INFINITY,
});

export const templatesQuery = queryOptions({
	queryKey: ["documents", "templates"],
	queryFn: ({ signal }) => unwrap(api.GET("/documents/templates", { signal })),
});

export const templateQuery = (id: string) =>
	queryOptions({
		queryKey: ["documents", "templates", id],
		queryFn: ({ signal }) =>
			unwrap(
				api.GET("/documents/templates/{id}", {
					params: { path: { id } },
					signal,
				}),
			),
	});

export const filesQuery = (filter: {
	page: number;
	query?: string | undefined;
	caseId?: string | undefined;
	clientId?: string | undefined;
}) =>
	queryOptions({
		queryKey: ["documents", "files", filter],
		queryFn: ({ signal }) =>
			unwrap(
				api.GET("/documents/files", { params: { query: filter }, signal }),
			),
		placeholderData: keepPreviousData,
	});
