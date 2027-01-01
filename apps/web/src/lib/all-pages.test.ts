import { expect, test, vi } from "vitest";
import { allPages } from "./all-pages.ts";

const items = (from: number, to: number) =>
	Array.from({ length: to - from }, (_, index) => ({ id: `${from + index}` }));

test("junta todas as páginas", async () => {
	const load = vi.fn(async ({ page }: { page: number }) =>
		page === 1
			? { items: items(0, 100), total: 130 }
			: { items: items(100, 130), total: 130 },
	);
	expect(await allPages(load)).toHaveLength(130);
	expect(load).toHaveBeenCalledTimes(2);
});

test("lista vazia é vazia, não erro", async () => {
	expect(await allPages(async () => ({ items: [], total: 0 }))).toEqual([]);
});

test("lê de novo se um item mudou de página durante a leitura", async () => {
	let call = 0;
	const result = await allPages(async ({ page }) => {
		call++;
		if (page === 1) return { items: items(0, 100), total: 101 };
		// Na primeira leitura a segunda página repete um item já visto.
		return { items: call === 2 ? items(99, 100) : items(100, 101), total: 101 };
	});
	expect(result).toHaveLength(101);
});

test("falha em vez de devolver uma lista incompleta", async () => {
	await expect(
		allPages(async () => ({ items: items(0, 1), total: 2 })),
	).rejects.toThrow();
});
