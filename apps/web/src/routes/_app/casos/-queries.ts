import type { paths } from "@rito/api-client";
import { addDays } from "@rito/ui/lib/civil-date";
import {
	keepPreviousData,
	type QueryClient,
	queryOptions,
} from "@tanstack/react-query";
import { allPages } from "@/lib/all-pages.ts";
import { ApiError, api, unwrap } from "@/lib/api.ts";
import { deadlinesKey } from "../prazos/-queries.ts";
import { courtsKey } from "../publicacoes/-queries.ts";

/** Tudo de casos: lista, detalhe, linha do tempo e as buscas de outras telas. */
export const casesKey = ["cases"] as const;

/**
 * Mudar um processo muda também o que se consulta nos tribunais, as publicações e os prazos ligados a ele. Só o
 * caso segura a janela aberta: uma consulta de tribunal com falha não pode fazer parecer que não salvou.
 */
export function refreshProceedings(queryClient: QueryClient): Promise<void> {
	void queryClient.invalidateQueries({ queryKey: courtsKey });
	void queryClient.invalidateQueries({ queryKey: deadlinesKey });
	return queryClient.invalidateQueries({ queryKey: casesKey });
}

const getCase = (id: string, signal: AbortSignal) =>
	unwrap(api.GET("/cases/{id}", { params: { path: { id } }, signal }));
const getTimeline = (id: string, page: number, signal: AbortSignal) =>
	unwrap(
		api.GET("/cases/{id}/timeline", {
			params: { path: { id }, query: { page } },
			signal,
		}),
	);

export type CaseDetail = Awaited<ReturnType<typeof getCase>>;
export type Proceeding = CaseDetail["proceedings"][number];
export type CaseArea = CaseDetail["area"];
export type CaseStatus = CaseDetail["status"];
export type TimelineEntry = Awaited<
	ReturnType<typeof getTimeline>
>["items"][number];
export type CaseBody =
	paths["/cases/"]["post"]["requestBody"]["content"]["application/json"];

export const casesQuery = (filter: {
	text?: string;
	status?: CaseStatus | undefined;
	area?: CaseArea | undefined;
	clientId?: string;
	page: number;
}) =>
	queryOptions({
		queryKey: [...casesKey, "list", filter],
		queryFn: ({ signal }) =>
			unwrap(
				api.GET("/cases/", {
					params: {
						query: {
							q: filter.text || undefined,
							status: filter.status,
							area: filter.area,
							clientId: filter.clientId,
							page: filter.page,
						},
					},
					signal,
				}),
			),
		placeholderData: keepPreviousData,
	});

export const caseQuery = (id: string) =>
	queryOptions({
		queryKey: [...casesKey, "detail", id],
		queryFn: ({ signal }) => getCase(id, signal),
	});

/** O caso onde este processo já está cadastrado, ou `null`. Um processo só pode estar em um caso. */
export const caseOfProceedingQuery = (cnjNumber: string) =>
	queryOptions({
		queryKey: [...casesKey, "of-proceeding", cnjNumber],
		queryFn: async ({ signal }) => {
			const { items } = await unwrap(
				api.GET("/cases/", { params: { query: { q: cnjNumber } }, signal }),
			);
			// A busca também olha o título, que pode citar o número de outro processo.
			return (
				items.find(({ proceedings }) =>
					proceedings.some((item) => item.cnjNumber === cnjNumber),
				) ?? null
			);
		},
	});

export const timelineQuery = (id: string, page: number) =>
	queryOptions({
		queryKey: [...casesKey, "timeline", id, page],
		queryFn: ({ signal }) => getTimeline(id, page, signal),
		placeholderData: keepPreviousData,
	});

/** Os que ainda pedem atenção, do que vence antes para o que vence depois. */
export const caseDeadlinesQuery = (caseId: string) =>
	queryOptions({
		queryKey: ["deadlines", "of-case", caseId],
		queryFn: ({ signal }) =>
			allPages((page) =>
				unwrap(
					api.GET("/deadlines/", {
						params: {
							query: { caseId, status: ["proposed", "open"], ...page },
						},
						signal,
					}),
				),
			),
	});

export const caseAppointmentsQuery = (caseId: string, today: string) =>
	queryOptions({
		queryKey: ["agenda", "of-case", caseId, today],
		queryFn: ({ signal }) =>
			allPages((page) =>
				unwrap(
					api.GET("/agenda/appointments", {
						params: {
							query: {
								caseId,
								from: today,
								to: addDays(today, 730),
								...page,
							},
						},
						signal,
					}),
				),
			),
	});

export const caseNoticesQuery = (
	caseId: string,
	filter: { page: number; handled?: "true" | "false"; pageSize?: number },
) =>
	queryOptions({
		queryKey: ["courts", "notices", "of-case", caseId, filter],
		queryFn: ({ signal }) =>
			unwrap(
				api.GET("/courts/notices", {
					params: { query: { caseId, ...filter } },
					signal,
				}),
			),
		placeholderData: keepPreviousData,
		// A publicação de um processo recém-cadastrado é ligada ao caso alguns instantes depois.
		refetchInterval: 60_000,
	});

export const caseDocumentsQuery = (caseId: string) =>
	queryOptions({
		queryKey: ["documents", "of-case", caseId],
		queryFn: ({ signal }) =>
			allPages((page) =>
				unwrap(
					api.GET("/documents/", {
						params: { query: { caseId, ...page } },
						signal,
					}),
				),
			),
	});

export const caseFilesQuery = (caseId: string) =>
	queryOptions({
		queryKey: ["documents", "files", "of-case", caseId],
		queryFn: ({ signal }) =>
			allPages((page) =>
				unwrap(
					api.GET("/documents/files", {
						params: { query: { caseId, ...page } },
						signal,
					}),
				),
			),
	});

export const dueTodayQuery = (caseId: string, today: string) =>
	queryOptions({
		queryKey: ["finance", "due-today", caseId, today],
		queryFn: ({ signal }) =>
			allPages((page) =>
				unwrap(
					api.GET("/finance/installments", {
						params: {
							query: {
								caseId,
								status: "receivable",
								from: today,
								to: today,
								...page,
							},
						},
						signal,
					}),
				),
			),
	});

export const caseFeesQuery = (caseId: string) =>
	queryOptions({
		queryKey: ["finance", "of-case", caseId],
		queryFn: ({ signal }) =>
			allPages((page) =>
				unwrap(
					api.GET("/finance/agreements", {
						params: { query: { caseId, ...page } },
						signal,
					}),
				),
			),
	});

/** O que o DataJud respondeu na última consulta. `null`: este processo ainda não foi consultado lá. */
export const datajudQuery = (proceedingId: string) =>
	queryOptions({
		queryKey: ["courts", "datajud", proceedingId],
		queryFn: ({ signal }) =>
			unwrap(
				api.GET("/courts/datajud/{id}", {
					params: { path: { id: proceedingId } },
					signal,
				}),
			).catch((error: unknown) => {
				if (error instanceof ApiError && error.status === 404) return null;
				throw error;
			}),
	});
