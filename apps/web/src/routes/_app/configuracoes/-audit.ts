import { keepPreviousData, queryOptions } from "@tanstack/react-query";
import { linkOptions } from "@tanstack/react-router";
import { api, unwrap } from "@/lib/api.ts";

export type ActorKind = "user" | "agent" | "system";

export const auditQuery = (filter: {
	page: number;
	from?: string | undefined;
	to?: string | undefined;
	module?: string | undefined;
	actorKind?: ActorKind | undefined;
}) =>
	queryOptions({
		queryKey: ["audit", filter],
		queryFn: ({ signal }) =>
			unwrap(api.GET("/audit/entries", { params: { query: filter }, signal })),
		placeholderData: keepPreviousData,
		staleTime: 0,
	});

export type AuditEntry = Awaited<
	ReturnType<NonNullable<ReturnType<typeof auditQuery>["queryFn"]>>
>["items"][number];

/** Nomes dos módulos do servidor, do jeito que a pessoa vê no menu. */
export const MODULE: Record<string, string> = {
	deadlines: "Prazos",
	courts: "Publicações",
	cases: "Casos",
	clients: "Clientes",
	documents: "Documentos",
	agenda: "Agenda",
	finance: "Financeiro",
	notifications: "Avisos",
	identity: "Acesso ao Rito",
};

export const MODULES = Object.entries(MODULE).map(([value, label]) => ({
	value,
	label,
}));

/** Tela do item alterado. O histórico guarda só o que foi feito; o nome do caso ou cliente está lá. */
export function entityLink({
	entityType,
	entityId: id,
}: Pick<AuditEntry, "entityType" | "entityId">) {
	if (!id) return null;
	switch (entityType) {
		case "case":
			return linkOptions({ to: "/casos/$id", params: { id } });
		case "client":
			return linkOptions({ to: "/clientes/$id", params: { id } });
		case "document":
			return linkOptions({ to: "/documentos/$id", params: { id } });
		case "template":
			return linkOptions({ to: "/documentos/modelos/$id", params: { id } });
		case "agreement":
			return linkOptions({ to: "/financeiro/contratos/$id", params: { id } });
		case "deadline":
			return linkOptions({ to: "/prazos", search: { id } });
		case "notice":
			return linkOptions({ to: "/publicacoes", search: { id } });
		case "appointment":
			return linkOptions({ to: "/agenda", search: { id } });
		default:
			return null;
	}
}
