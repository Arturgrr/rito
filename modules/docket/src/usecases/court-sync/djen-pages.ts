import type { CivilDate } from "@rito/module-kit";
import {
	type CourtCommunication,
	DJEN_PAGE_SIZE,
	type DjenPage,
	type DjenProvider,
	FORMAT_CHANGED,
} from "../../providers/djen-provider.ts";
import type { Query } from "./djen-queries.ts";
import type { Window } from "./djen-windows.ts";
import { isOutage, isRefusal, SourceError } from "./source-error.ts";
import type { ItemToCheck } from "./unreadable.ts";

/** Acima disto o período é dividido: página funda é onde a paginação do DJEN falha. */
const MAX_PAGES = 10;
const MAX_PAGES_ONE_DAY = 100;
/** Teto de `count`: neste valor ele não informa nada. */
const COUNT_CAP = 10_000;

/** O que uma execução já viu, somando consultas e períodos. */
export interface Progress {
	seen: Set<string>;
	added: number;
	outagesInRow: number;
	/** Um dia que respondeu nesta execução: prova de que o DJEN está no ar e aceita esta consulta. */
	goodDay: CivilDate | null;
	/** Dias sem leitura, com o motivo. */
	stuck: Map<CivilDate, string>;
	/** Última falha de verdade: vale mais que o "em pausa" que ela mesma provoca. */
	failure: SourceError | null;
	/** Algum dia foi dado como ruim sem perguntar ao DJEN. */
	assumed: boolean;
}

export const newProgress = (): Progress => ({
	seen: new Set(),
	added: 0,
	outagesInRow: 0,
	goodDay: null,
	stuck: new Map(),
	failure: null,
	assumed: false,
});

export interface Collected {
	certain: CourtCommunication[];
	doubtful: CourtCommunication[];
	/** De outra pessoa, com OAB parecida. */
	others: CourtCommunication[];
	unreadable: ItemToCheck[];
	keys: Set<string>;
}

type Reading = { collected: Collected } & (
	| { outcome: "complete" | "too_many" | "unstable" }
	| { outcome: "failed"; error: SourceError }
);

/** O DJEN não atendeu ao filtro pedido. */
export class FilterIgnored extends SourceError {}

/** Lê as páginas de um período. O que chegou volta sempre, mesmo que a leitura não sirva como completa. */
export async function readOnce(
	djen: DjenProvider,
	query: Query,
	window: Window,
	progress: Progress,
): Promise<Reading> {
	const collected: Collected = {
		certain: [],
		doubtful: [],
		others: [],
		unreadable: [],
		keys: new Set(),
	};
	try {
		const outcome = await readPages(djen, query, window, progress, collected);
		return { collected, outcome };
	} catch (error) {
		if (!(error instanceof SourceError)) throw error;
		return { collected, outcome: "failed", error };
	}
}

async function readPages(
	djen: DjenProvider,
	query: Query,
	window: Window,
	progress: Progress,
	collected: Collected,
): Promise<"complete" | "too_many" | "unstable"> {
	const divisible = window.from < window.to;
	const maxPages = divisible ? MAX_PAGES : MAX_PAGES_ONE_DAY;
	let received = 0;
	let firstPageSize = 0;
	/** O maior total informado: a última página às vezes traz um menor. */
	let announced = 0;
	let reordered = false;
	for (let number = 1; number <= maxPages; number++) {
		const page = await readPage(
			djen,
			query,
			window,
			number,
			{ firstPageSize, promisesMore: announced > received },
			progress,
		);
		if (number === 1) firstPageSize = page.received;
		received += page.received;
		announced = Math.max(announced, page.count);
		const classes = page.items.map(query.classify);
		if (classes.length >= 3 && classes.every((c) => c === "unrelated")) {
			throw new FilterIgnored(
				"O DJEN respondeu com publicações que não são da consulta feita.",
			);
		}
		// Repetição dentro da página é só um registro em dobro. Entre páginas, a ordem mudou no meio da leitura,
		// e outra publicação pode ter sido pulada.
		const keys = new Set(keysOf(page));
		const fresh = [...keys].filter((key) => !collected.keys.has(key));
		if (fresh.length < keys.size) reordered = true;
		for (const [index, item] of page.items.entries()) {
			const owner = classes[index];
			if (owner === "certain") collected.certain.push(item);
			else if (owner === "other") collected.others.push(item);
			else collected.doubtful.push(item);
		}
		collected.unreadable.push(...page.unreadable);
		for (const key of fresh) collected.keys.add(key);
		if (page.formatChanged) throw new SourceError(FORMAT_CHANGED);
		// Só acabou se a página veio vazia ou menor que a primeira. Uma primeira página com menos de 100 pode
		// ser o limite do servidor que diminuiu, então confirma com mais uma consulta: quase toda consulta
		// volta vazia já na primeira e não paga essa.
		const finished =
			page.received === 0 || (number > 1 && page.received < firstPageSize);
		// Página sem nada novo: a paginação não anda, e pedir as próximas não ajuda.
		if (reordered && (finished || fresh.length === 0)) return "unstable";
		if (!finished) continue;
		if (announced > received && announced < COUNT_CAP) {
			throw new SourceError(
				"O DJEN entregou menos publicações do que informou.",
			);
		}
		return "complete";
	}
	return reordered ? "unstable" : "too_many";
}

/**
 * Servidor que recusa a página 2 depois de aceitar a 1, curta e sem prometer mais, está dizendo que ela
 * não existe. Em qualquer outro ponto a recusa é falha.
 */
async function readPage(
	djen: DjenProvider,
	query: Query,
	window: Window,
	number: number,
	first: { firstPageSize: number; promisesMore: boolean },
	progress: Progress,
): Promise<DjenPage> {
	try {
		const page = await djen.page(query.filter, window, number);
		progress.outagesInRow = 0;
		return page;
	} catch (error) {
		if (isOutage(error)) progress.outagesInRow += 1;
		const confirming =
			number === 2 &&
			first.firstPageSize < DJEN_PAGE_SIZE &&
			!first.promisesMore;
		if (!confirming || !isRefusal(error)) throw error;
		return {
			items: [],
			unreadable: [],
			received: 0,
			count: 0,
			formatChanged: false,
		};
	}
}

const keysOf = (page: DjenPage) => [
	...page.items.map((item) => item.externalId),
	...page.unreadable.map((item) => item.externalKey),
];
