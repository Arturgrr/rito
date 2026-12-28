import { queryOptions, useQuery } from "@tanstack/react-query";
import { api, unwrap } from "./api.ts";

export const membersQuery = queryOptions({
	queryKey: ["identity", "members"],
	queryFn: ({ signal }) => unwrap(api.GET("/identity/members", { signal })),
	staleTime: 5 * 60_000,
});

/** Nome de quem fez algo. Enquanto não se sabe, "Alguém do escritório", nunca um código. */
export function useMemberName(): (userId: string | null) => string {
	const members = useQuery(membersQuery);
	return (userId) =>
		members.data?.find((member) => member.userId === userId)?.name ??
		"Alguém do escritório";
}
