import type { paths } from "@rito/api-client";
import { queryOptions, skipToken } from "@tanstack/react-query";
import { allPages } from "@/lib/all-pages.ts";
import { api, unwrap } from "@/lib/api.ts";

type Json<Responses> = Responses extends {
	200: { content: { "application/json": infer Body } };
}
	? Body
	: never;

export type DeadlineDetail = Json<paths["/deadlines/{id}"]["get"]["responses"]>;
export type Deadline = Json<
	paths["/deadlines/"]["get"]["responses"]
>["items"][number];
export type DeadlineStatus = Deadline["status"];
export type StoredCalculation = NonNullable<DeadlineDetail["calculation"]>;
export type Computation = Json<
	paths["/deadlines/calculate"]["post"]["responses"]
>;
export type CalculationInput =
	paths["/deadlines/calculate"]["post"]["requestBody"]["content"]["application/json"];
export type Task = Json<
	paths["/deadlines/tasks"]["get"]["responses"]
>["items"][number];
export type CourtCalendar = Json<
	paths["/deadlines/calendars"]["get"]["responses"]
>[number];
export type Closure = Json<
	paths["/deadlines/closures"]["get"]["responses"]
>[number];

/** Tudo do módulo de prazos. Invalide por ela depois de qualquer mudança: um prazo aparece em várias telas. */
export const deadlinesKey = ["deadlines"] as const;

/** A tela pode ficar aberta o dia todo, e o "hoje" muda à meia-noite. */
export const REFRESH_MS = 5 * 60_000;

export const boardQuery = queryOptions({
	queryKey: [...deadlinesKey, "board"],
	queryFn: ({ signal }) => unwrap(api.GET("/deadlines/board", { signal })),
	refetchInterval: REFRESH_MS,
});

const listAll = (
	query: NonNullable<paths["/deadlines/"]["get"]["parameters"]["query"]>,
	signal: AbortSignal,
) =>
	allPages((page) =>
		unwrap(
			api.GET("/deadlines/", {
				params: { query: { ...query, ...page } },
				signal,
			}),
		),
	);

/** Todos os prazos por resolver. O "hoje" vem do servidor: o relógio do aparelho pode estar errado. */
export const pendingQuery = queryOptions({
	queryKey: [...deadlinesKey, "pending"],
	async queryFn({ signal }) {
		const [{ today }, items] = await Promise.all([
			unwrap(api.GET("/deadlines/board", { signal })),
			listAll({ status: ["proposed", "open"] }, signal),
		]);
		return { today, items };
	},
	refetchInterval: REFRESH_MS,
});

export const closedQuery = (status: "done" | "dismissed", page: number) =>
	queryOptions({
		queryKey: [...deadlinesKey, "closed", status, page],
		queryFn: ({ signal }) =>
			unwrap(
				api.GET("/deadlines/", {
					params: { query: { status: [status], page } },
					signal,
				}),
			),
	});

export const noticeDeadlinesQuery = (noticeId: string) =>
	queryOptions({
		queryKey: [...deadlinesKey, "of-notice", noticeId],
		queryFn: ({ signal }) => listAll({ noticeId }, signal),
	});

/**
 * Publicações, disponibilizadas a partir de `since`, de que já saiu algum prazo, resolvido ou não. O
 * vencimento nunca é antes da disponibilização, e isso limita a busca nos já resolvidos.
 */
export const noticeIdsWithDeadlineQuery = (since: string) =>
	queryOptions({
		queryKey: [...deadlinesKey, "notice-ids", since],
		async queryFn({ signal }) {
			const [pending, closed] = await Promise.all([
				listAll({ status: ["proposed", "open"] }, signal),
				listAll({ status: ["done", "dismissed"], from: since }, signal),
			]);
			return [...pending, ...closed].flatMap(({ noticeId }) => noticeId ?? []);
		},
		refetchInterval: REFRESH_MS,
	});

export const deadlineQuery = (id: string) =>
	queryOptions({
		queryKey: [...deadlinesKey, "detail", id],
		queryFn: ({ signal }) =>
			unwrap(api.GET("/deadlines/{id}", { params: { path: { id } }, signal })),
	});

/** Sem dados suficientes (`null`), não consulta nada. */
export const calculateQuery = (input: CalculationInput | null) =>
	queryOptions({
		queryKey: [...deadlinesKey, "calculate", input],
		queryFn: input
			? ({ signal }) =>
					unwrap(api.POST("/deadlines/calculate", { body: input, signal }))
			: skipToken,
	});

export const tasksQuery = (query: {
	status: "open" | "done";
	deadlineId?: string;
	to?: string;
	page?: number;
}) =>
	queryOptions({
		queryKey: [...deadlinesKey, "tasks", query],
		queryFn: ({ signal }) =>
			unwrap(api.GET("/deadlines/tasks", { params: { query }, signal })),
		refetchInterval: REFRESH_MS,
	});

export const calendarsQuery = queryOptions({
	queryKey: [...deadlinesKey, "calendars"],
	queryFn: ({ signal }) => unwrap(api.GET("/deadlines/calendars", { signal })),
});

export const closuresQuery = queryOptions({
	queryKey: [...deadlinesKey, "closures"],
	queryFn: ({ signal }) => unwrap(api.GET("/deadlines/closures", { signal })),
});
