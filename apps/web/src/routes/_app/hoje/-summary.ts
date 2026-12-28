import type { Deadline } from "../prazos/-queries.ts";

interface Section {
	total: number;
	items: Deadline[];
}
export interface Board {
	today: string;
	overdue: Section;
	dueToday: Section;
	nextSevenDays: Section;
	toConfirm: Section;
}

/**
 * Sugestões que ainda não aparecem nas listas por data. As que vencem até a semana que vem já estão lá,
 * marcadas; repeti-las faria a tela parecer ter o dobro de prazos.
 */
export function laterProposals(board: Board): Section {
	const shown = new Set(
		[board.overdue, board.dueToday, board.nextSevenDays].flatMap((section) =>
			section.items.map(({ id }) => id),
		),
	);
	const items = board.toConfirm.items.filter(({ id }) => !shown.has(id));
	const repeated = board.toConfirm.items.length - items.length;
	return { items, total: board.toConfirm.total - repeated };
}

const list = new Intl.ListFormat("pt-BR", { type: "conjunction" });

/** "Nenhum prazo vencido, nenhum prazo para hoje e nenhuma tarefa." Vazio se não há o que dizer. */
export function describeNothing(items: readonly string[]): string | null {
	if (items.length === 0) return null;
	const text = list.format(items);
	return `${text.charAt(0).toUpperCase()}${text.slice(1)}.`;
}
