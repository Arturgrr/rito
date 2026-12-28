import { mayBeRealDeadline } from "../prazos/-dates.ts";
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
	readings: Section;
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

export interface NoticeToRead {
	notice: NoticeItem;
	/** Prazos que o Rito desconfia que existem e não conseguiu calcular. */
	possible: string[];
}

/**
 * Cada publicação esperando decisão em um lugar só. Para ler: as que ninguém leu e as de que não saiu prazo
 * nenhum (a leitura automática pode ter falhado). As outras já aparecem pelos prazos.
 */
export function splitNotices(
	notices: readonly NoticeItem[],
	deadlines: readonly Deadline[],
): {
	toRead: NoticeToRead[];
	decided: NoticeItem[];
	/** Lembretes de leitura cuja publicação já saiu da lista. */
	loose: Deadline[];
} {
	const waiting = new Set(notices.map(({ id }) => id));
	const byNotice = new Map<string, Deadline[]>();
	const loose: Deadline[] = [];
	for (const deadline of deadlines) {
		const { noticeId, needsReading } = deadline;
		if (noticeId && waiting.has(noticeId)) {
			byNotice.set(noticeId, [...(byNotice.get(noticeId) ?? []), deadline]);
		} else if (needsReading) loose.push(deadline);
	}
	const toRead: NoticeToRead[] = [];
	const decided: NoticeItem[] = [];
	for (const notice of notices) {
		const known = byNotice.get(notice.id);
		const readings = known?.filter(({ needsReading }) => needsReading) ?? [];
		if (known && readings.length === 0) decided.push(notice);
		else {
			toRead.push({
				notice,
				possible: readings
					.filter(mayBeRealDeadline)
					.map(({ title }) => title.replace(/^Conferir prazo: /, "")),
			});
		}
	}
	toRead.sort((a, b) =>
		b.notice.availableOn.localeCompare(a.notice.availableOn),
	);
	return { toRead, decided, loose };
}

/**
 * Listas de prazo vazias, em palavras. Com publicação por ler não diz nada: pode haver prazo nela.
 */
export function emptyDeadlineLists(board: Board, unread: number): string[] {
	if (unread > 0 || board.readings.total > 0) return [];
	const checks: [Section, string][] = [
		[board.overdue, "nenhum prazo vencido"],
		[board.dueToday, "nenhum prazo para hoje"],
		[board.nextSevenDays, "nenhum prazo nos próximos 7 dias"],
	];
	return checks.flatMap(([{ total }, text]) => (total === 0 ? text : []));
}

const list = new Intl.ListFormat("pt-BR", { type: "conjunction" });

/** "Nenhum prazo vencido, nenhum prazo para hoje e nenhuma tarefa." Vazio se não há o que dizer. */
export function describeNothing(items: readonly string[]): string | null {
	if (items.length === 0) return null;
	const text = list.format(items);
	return `${text.charAt(0).toUpperCase()}${text.slice(1)}.`;
}
