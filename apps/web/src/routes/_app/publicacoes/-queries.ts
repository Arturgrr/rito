import type { paths } from "@rito/api-client";
import { queryOptions, skipToken } from "@tanstack/react-query";
import { allPages } from "@/lib/all-pages.ts";
import { api, unwrap } from "@/lib/api.ts";

type Json<Responses> = Responses extends {
	200: { content: { "application/json": infer Body } };
}
	? Body
	: never;

export type NoticeItem = Json<
	paths["/courts/notices"]["get"]["responses"]
>["items"][number];
export type NoticeDetail = Json<
	paths["/courts/notices/{id}"]["get"]["responses"]
>;
export type SyncOverview = Json<paths["/courts/sync"]["get"]["responses"]>;
export type NoticeFilter = NonNullable<
	paths["/courts/notices"]["get"]["parameters"]["query"]
>;

/** Filtros da lista, guardados na URL. */
export interface ListSearch {
	situacao?: "tratadas" | "todas" | undefined;
	tribunal?: string | undefined;
	de?: string | undefined;
	ate?: string | undefined;
	busca?: string | undefined;
	pagina?: number | undefined;
}

export const courtsKey = ["courts"] as const;
export const noticesKey = [...courtsKey, "notices"] as const;

export const noticesQuery = (filter: NoticeFilter) =>
	queryOptions({
		queryKey: [...noticesKey, "list", filter],
		queryFn: ({ signal }) =>
			unwrap(api.GET("/courts/notices", { params: { query: filter }, signal })),
		refetchInterval: 5 * 60_000,
	});

/** Todas as que esperam decisão, para nenhuma ficar de fora da tela Hoje. */
export const waitingNoticesQuery = queryOptions({
	queryKey: [...noticesKey, "waiting"],
	queryFn: ({ signal }) =>
		allPages((page) =>
			unwrap(
				api.GET("/courts/notices", {
					params: { query: { handled: "false", ...page } },
					signal,
				}),
			),
		),
	refetchInterval: 5 * 60_000,
});

/** Quantas "Já resolvi as antigas" marcaria. Fica sob a chave das publicações para mudar junto com elas. */
export const olderNoticesQuery = (availableThrough: string | null) =>
	queryOptions({
		queryKey: [...noticesKey, "older", availableThrough],
		queryFn: availableThrough
			? ({ signal }) =>
					unwrap(
						api.GET("/courts/notices/handle-older", {
							params: { query: { availableThrough } },
							signal,
						}),
					)
			: skipToken,
	});

export const noticeQuery = (id: string) =>
	queryOptions({
		queryKey: [...noticesKey, "detail", id],
		queryFn: ({ signal }) =>
			unwrap(
				api.GET("/courts/notices/{id}", { params: { path: { id } }, signal }),
			),
	});

/** Atualiza de minuto em minuto: a tela aberta não pode continuar dizendo que está tudo certo. */
export const syncQuery = queryOptions({
	queryKey: [...courtsKey, "sync"],
	queryFn: ({ signal }) => unwrap(api.GET("/courts/sync", { signal })),
	refetchInterval: 60_000,
});
