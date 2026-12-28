import { keepPreviousData, queryOptions } from "@tanstack/react-query";
import { api, unwrap } from "@/lib/api.ts";
import { notificationsKey } from "@/lib/notifications.ts";

export interface Channels {
	inApp: boolean;
	email: boolean;
	push: boolean;
}

export const preferencesQuery = queryOptions({
	queryKey: [...notificationsKey, "preferences"],
	queryFn: ({ signal }) =>
		unwrap(api.GET("/notifications/preferences", { signal })),
});

export type Preference = Awaited<
	ReturnType<NonNullable<typeof preferencesQuery.queryFn>>
>[number];

/** Quais canais o servidor tem configurados, seja qual for a preferência da pessoa. */
export const channelsQuery = queryOptions({
	queryKey: [...notificationsKey, "channels"],
	queryFn: ({ signal }) =>
		unwrap(api.GET("/notifications/channels", { signal })),
});

export const failedDeliveriesQuery = (page: number) =>
	queryOptions({
		queryKey: [...notificationsKey, "failed-deliveries", page],
		queryFn: ({ signal }) =>
			unwrap(
				api.GET("/notifications/deliveries", {
					params: { query: { failedOnly: "true", page, pageSize: 10 } },
					signal,
				}),
			),
		placeholderData: keepPreviousData,
	});
