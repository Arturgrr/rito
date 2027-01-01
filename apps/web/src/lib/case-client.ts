import type { ComboboxOption } from "@rito/ui/components/combobox";
import {
	keepPreviousData,
	queryOptions,
	useQueries,
	useQuery,
} from "@tanstack/react-query";
import { useState } from "react";
import { ApiError, api, errorMessage, unwrap } from "./api.ts";
import { useDebouncedValue } from "./use-debounced-value.ts";

/** Lista curta: com muitos nomes parecidos, é mais fácil digitar mais uma letra do que rolar. */
const OPTIONS = 20;

function useSearchedOptions(
	name: "case-options" | "client-options",
	filter: string | undefined,
	load: (q: string, signal: AbortSignal) => Promise<ComboboxOption[]>,
) {
	const [text, setText] = useState("");
	const q = useDebouncedValue(text);
	const query = useQuery({
		queryKey: [name === "case-options" ? "cases" : "clients", name, filter, q],
		queryFn: ({ signal }) => load(q, signal),
		placeholderData: keepPreviousData,
	});
	return {
		options: query.data ?? [],
		onSearch: setText,
		loading: query.isFetching || q !== text,
		error: query.isError ? errorMessage(query.error) : undefined,
	};
}

/** Para `ComboboxField`: `<field.ComboboxField label="Cliente" {...clients} />`. */
export function useClientOptions() {
	return useSearchedOptions("client-options", undefined, async (q, signal) => {
		const { items } = await unwrap(
			api.GET("/clients/", {
				params: { query: { q: q || undefined, pageSize: OPTIONS } },
				signal,
			}),
		);
		return items.map((client) => ({
			value: client.id,
			label: client.name,
			...(client.maskedDocument ? { description: client.maskedDocument } : {}),
		}));
	});
}

/** Com `clientId`, só os casos desse cliente. */
export function useCaseOptions(clientId?: string) {
	return useSearchedOptions("case-options", clientId, async (q, signal) => {
		const { items } = await unwrap(
			api.GET("/cases/", {
				params: { query: { q: q || undefined, clientId, pageSize: OPTIONS } },
				signal,
			}),
		);
		return items.map((item) => ({
			value: item.id,
			label: item.title,
			description: item.clients.flatMap(({ name }) => name ?? []).join(", "),
		}));
	});
}

/** Chaves próprias: quem altera caso ou cliente invalida o prefixo e isto se atualiza junto. */
export const caseSummaryQuery = (id: string) =>
	queryOptions({
		queryKey: ["cases", "summary", id],
		queryFn: ({ signal }) =>
			unwrap(api.GET("/cases/{id}", { params: { path: { id } }, signal })),
		staleTime: 5 * 60_000,
	});

const clientSummaryQuery = (id: string) =>
	queryOptions({
		queryKey: ["clients", "summary", id],
		queryFn: ({ signal }) =>
			unwrap(api.GET("/clients/{id}", { params: { path: { id } }, signal })),
		staleTime: 5 * 60_000,
	});

const nameOf = (
	query: { data: string | undefined; error: unknown },
	missing: string,
) =>
	query.data ??
	(query.error
		? query.error instanceof ApiError && query.error.status === 404
			? missing
			: "Nome indisponível agora"
		: "…");

/** Nomes para telas em que a API só devolve o `id`. Falha vira texto, nunca some calada. */
export function useCaseTitles(ids: readonly (string | null)[]) {
	const unique = [...new Set(ids)].filter((id) => id !== null);
	const queries = useQueries({
		queries: unique.map((id) => ({
			...caseSummaryQuery(id),
			select: ({ title }: { title: string }) => title,
		})),
	});
	return new Map(
		unique.map((id, index) => [
			id,
			nameOf(
				queries[index] ?? { data: undefined, error: null },
				"Caso não encontrado",
			),
		]),
	);
}

export function useClientNames(ids: readonly (string | null)[]) {
	const unique = [...new Set(ids)].filter((id) => id !== null);
	const queries = useQueries({
		queries: unique.map((id) => ({
			...clientSummaryQuery(id),
			select: ({ name }: { name: string }) => name,
		})),
	});
	return new Map(
		unique.map((id, index) => [
			id,
			nameOf(
				queries[index] ?? { data: undefined, error: null },
				"Cliente não encontrado",
			),
		]),
	);
}
