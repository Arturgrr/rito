import { type QueryClient, queryOptions } from "@tanstack/react-query";
import { api, unwrap } from "@/lib/api.ts";
import { authCall, authClient } from "@/lib/auth.ts";
import { courtsKey } from "../publicacoes/-queries.ts";

export const sessionsQuery = queryOptions({
	queryKey: ["identity", "sessions"],
	async queryFn() {
		const [current, sessions] = await Promise.all([
			authCall(authClient.getSession()),
			authCall(authClient.listSessions()),
		]);
		const currentId = current?.session.id;
		return sessions
			.map((session) => ({
				token: session.token,
				device: describeDevice(session.userAgent ?? ""),
				lastUsedAt: new Date(session.updatedAt).toISOString(),
				current: session.id === currentId,
			}))
			.sort(
				(a, b) =>
					Number(b.current) - Number(a.current) ||
					b.lastUsedAt.localeCompare(a.lastUsedAt),
			);
	},
});

export const oabsQuery = queryOptions({
	queryKey: ["identity", "oab-registrations"],
	queryFn: ({ signal }) =>
		unwrap(api.GET("/identity/oab-registrations", { signal })),
});

/** Mudar uma OAB muda também o que o Rito diz sobre as consultas ao tribunal, aqui, em Publicações e em Hoje. */
export function refreshOabs(queryClient: QueryClient): Promise<unknown> {
	return Promise.all([
		queryClient.invalidateQueries({ queryKey: oabsQuery.queryKey }),
		queryClient.invalidateQueries({ queryKey: courtsKey }),
	]);
}

export const agentsQuery = queryOptions({
	queryKey: ["identity", "agent-connections"],
	queryFn: ({ signal }) =>
		unwrap(api.GET("/identity/agent-connections", { signal })),
});

/** "Chrome no Windows". A ordem importa: o Edge também diz que é Chrome, e o Chrome, Safari. */
export function describeDevice(userAgent: string): string {
	const find = (options: readonly (readonly [RegExp, string])[]) =>
		options.find(([pattern]) => pattern.test(userAgent))?.[1];
	const browser = find([
		[/Edg/, "Edge"],
		[/OPR\//, "Opera"],
		[/Firefox|FxiOS/, "Firefox"],
		[/Chrome|CriOS/, "Chrome"],
		[/Safari/, "Safari"],
	]);
	const system = find([
		[/iPhone/, "iPhone"],
		[/iPad/, "iPad"],
		[/Android/, "Android"],
		[/Windows/, "Windows"],
		[/Mac OS X|Macintosh/, "Mac"],
		[/Linux|CrOS/, "Linux"],
	]);
	if (!browser && !system) return "Aparelho desconhecido";
	if (!system) return browser ?? "";
	return browser ? `${browser} no ${system}` : system;
}
