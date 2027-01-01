import {
	infiniteQueryOptions,
	queryOptions,
	useMutation,
	useQueryClient,
} from "@tanstack/react-query";
import { api, unwrap } from "./api.ts";

export const notificationsKey = ["notifications"];

const PAGE_SIZE = 20;

export const unreadCountQuery = queryOptions({
	queryKey: [...notificationsKey, "unread-count"],
	queryFn: ({ signal }) =>
		unwrap(api.GET("/notifications/unread-count", { signal })),
	// Só com a aba à vista; ao voltar para ela, o React Query confere na hora.
	refetchInterval: 60_000,
});

export const inboxQuery = infiniteQueryOptions({
	queryKey: [...notificationsKey, "inbox"],
	queryFn: ({ pageParam, signal }) =>
		unwrap(
			api.GET("/notifications/", {
				params: { query: { page: pageParam, pageSize: PAGE_SIZE } },
				signal,
			}),
		),
	initialPageParam: 1,
	getNextPageParam: ({ page, pageSize, total }) =>
		page * pageSize < total ? page + 1 : undefined,
	staleTime: 0,
});

export function useMarkRead() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (id: string) =>
			unwrap(
				api.POST("/notifications/{id}/read", { params: { path: { id } } }),
			),
		onSettled: () =>
			queryClient.invalidateQueries({ queryKey: notificationsKey }),
	});
}

export function useMarkAllRead() {
	const queryClient = useQueryClient();
	return useMutation({
		/** `lastSeenId`: o mais novo na tela. O que chegou depois continua não lido. */
		mutationFn: (lastSeenId: string) =>
			unwrap(api.POST("/notifications/read-all", { body: { lastSeenId } })),
		onSettled: () =>
			queryClient.invalidateQueries({ queryKey: notificationsKey }),
	});
}
