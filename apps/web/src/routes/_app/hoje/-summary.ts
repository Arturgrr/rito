import type { Deadline } from "../prazos/-queries.ts";
import type { NoticeItem } from "../publicacoes/-queries.ts";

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

/**
 * Separa as publicações de que não saiu prazo nenhum. A leitura automática pode falhar ou não entender o
 * texto; essas são as que ninguém mais vai lembrar.
 */
export function splitByDeadline(
	notices: readonly NoticeItem[],
	withDeadline: readonly string[],
): { without: NoticeItem[]; others: NoticeItem[] } {
	const known = new Set(withDeadline);
	return {
		without: notices.filter(({ id }) => !known.has(id)),
		others: notices.filter(({ id }) => known.has(id)),
	};
}

const list = new Intl.ListFormat("pt-BR", { type: "conjunction" });

/** "Nenhum prazo vencido, nenhum prazo para hoje e nenhuma tarefa." Vazio se não há o que dizer. */
export function describeNothing(items: readonly string[]): string | null {
	if (items.length === 0) return null;
	const text = list.format(items);
	return `${text.charAt(0).toUpperCase()}${text.slice(1)}.`;
}
