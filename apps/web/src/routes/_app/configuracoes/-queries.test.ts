import { QueryClient } from "@tanstack/react-query";
import { expect, test } from "vitest";
import { noticesQuery, syncQuery } from "../publicacoes/-queries.ts";
import { describeDevice, refreshOabs } from "./-queries.ts";

test("aparelho em palavras simples", () => {
	expect(
		describeDevice(
			"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36 Edg/140.0",
		),
	).toBe("Edge no Windows");
	expect(
		describeDevice(
			"Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
		),
	).toBe("Safari no iPhone");
	expect(describeDevice("")).toBe("Aparelho desconhecido");
});

test("mudar uma OAB refaz a situação das consultas e as publicações, que aparecem em Hoje", async () => {
	const queryClient = new QueryClient();
	const keys = [syncQuery.queryKey, noticesQuery({ page: 1 }).queryKey];
	for (const queryKey of keys)
		queryClient.setQueryData(queryKey, null as never);
	await refreshOabs(queryClient);
	for (const queryKey of keys) {
		expect(queryClient.getQueryState(queryKey)?.isInvalidated).toBe(true);
	}
});
