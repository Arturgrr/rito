import { z } from "zod";

const emptyPage = z.object({
	items: z.array(z.unknown()).length(0),
	page: z.number().min(2),
	pageSize: z.number().positive(),
	total: z.number(),
});

/** Última página que existe, se a resposta veio vazia por passar do fim da lista. Senão, `null`. */
export function pageBeyondEnd(data: unknown): number | null {
	const { success, data: page } = emptyPage.safeParse(data);
	return success ? Math.max(1, Math.ceil(page.total / page.pageSize)) : null;
}
