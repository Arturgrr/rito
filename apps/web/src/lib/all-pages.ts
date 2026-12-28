interface Page<Item> {
	items: Item[];
	total: number;
}

const PAGE_SIZE = 100;
const ATTEMPTS = 3;

/**
 * Lê a lista inteira. Se algo mudou de lugar entre uma página e outra, lê de novo; se não fechar com o
 * total, falha: mostrar uma lista incompleta como se fosse completa esconderia um prazo.
 */
export async function allPages<Item extends { id: string }>(
	load: (page: { page: number; pageSize: number }) => Promise<Page<Item>>,
): Promise<Item[]> {
	for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
		const items = new Map<string, Item>();
		let total = 0;
		let page = 1;
		do {
			const result = await load({ page, pageSize: PAGE_SIZE });
			total = result.total;
			for (const item of result.items) items.set(item.id, item);
			page++;
		} while ((page - 1) * PAGE_SIZE < total);
		if (items.size === total) return [...items.values()];
	}
	throw new Error("a lista mudou durante a leitura");
}
