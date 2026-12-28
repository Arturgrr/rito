import type { ModuleDb } from "@rito/db";
import {
	addDays,
	type CivilDate,
	daysBetween,
	type RequestContext,
	today,
} from "@rito/module-kit";
import type { Clock } from "./clock.ts";
import {
	type CourtCommunication,
	DJEN_PAGE_SIZE,
	type DjenClient,
	type DjenFilter,
	type DjenPage,
} from "./djen-client.ts";
import type { NoticeStore } from "./notice-store.ts";
import { mentionsLawyer, type OabTarget, oabQueries } from "./oab.ts";
import { SourceError } from "./source-error.ts";
import type { SyncCursors } from "./sync-cursors.ts";
import type { Cursor } from "./sync-status.ts";
import type { UnreadableItem } from "./unreadable.ts";

const FIRST_LOOKBACK_DAYS = 30;
/** O tribunal pode publicar com atraso ou retificar: os últimos dias são sempre relidos. */
const OVERLAP_DAYS = 7;
/** Uma vez por dia relê mais longe, para achar publicação e cancelamento tardios. */
const DEEP_LOOKBACK_DAYS = 30;
/** Período gravado de uma vez. Se cair no meio, a próxima consulta continua do último gravado. */
const WINDOW_DAYS = 10;
/** Acima disto o período é dividido: página funda é onde a paginação do DJEN falha. */
const SPLIT_ABOVE = 1_000;
const MAX_PAGES_ONE_DAY = 100;

interface Window {
	from: CivilDate;
	to: CivilDate;
}
interface Query {
	filter: DjenFilter;
	/** O registro tem mesmo o número pedido. */
	answers(item: CourtCommunication): boolean;
	accepts(item: CourtCommunication): boolean;
}
interface Collected {
	items: CourtCommunication[];
	unreadable: UnreadableItem[];
}

export function createDjenSync(input: {
	db: ModuleDb;
	client: DjenClient;
	store: NoticeStore;
	cursors: SyncCursors;
	clock: Clock;
}) {
	const { db, client, store, cursors, clock } = input;

	/** Lê todas as páginas de um período. `null` se há resultado demais e dá para dividir o período. */
	async function readAll(
		query: Query,
		window: Window,
	): Promise<Collected | null> {
		const divisible = window.from < window.to;
		const maxPages = divisible
			? SPLIT_ABOVE / DJEN_PAGE_SIZE
			: MAX_PAGES_ONE_DAY;
		const collected: Collected = { items: [], unreadable: [] };
		const seen = new Set<string>();
		let received = 0;
		let firstPageSize = 0;
		for (let number = 1; number <= maxPages; number++) {
			const page = await readPage(query, window, number, firstPageSize);
			if (divisible && page.count > SPLIT_ABOVE) return null;
			if (number === 1) firstPageSize = page.received;
			received += page.received;
			const fresh = keysOf(page).filter((key) => !seen.has(key));
			if (page.received > 0 && fresh.length === 0) {
				throw new SourceError(
					"O DJEN repetiu a mesma página: não dá para garantir que veio tudo.",
					false,
				);
			}
			if (page.items.length >= 3 && !page.items.some(query.answers)) {
				throw new SourceError(
					"O DJEN respondeu com publicações que não são da consulta feita.",
					false,
				);
			}
			for (const key of fresh) seen.add(key);
			collected.items.push(...page.items.filter(query.accepts));
			collected.unreadable.push(...page.unreadable);
			// Só acabou se a página veio vazia ou menor que a primeira. Uma primeira página com menos de 100 pode
			// ser o limite do servidor que diminuiu, então confirma com mais uma consulta: quase toda consulta
			// volta vazia já na primeira e não paga essa.
			const finished =
				page.received === 0 || (number > 1 && page.received < firstPageSize);
			if (!finished) continue;
			if (page.count > received) {
				throw new SourceError(
					"O DJEN entregou menos publicações do que informou.",
					false,
				);
			}
			return collected;
		}
		if (divisible) return null;
		throw new SourceError(
			"Há publicações demais num único dia para ler por completo.",
			false,
		);
	}

	/**
	 * Servidor que recusa a página 2 depois de aceitar a 1, curta, está dizendo que ela não existe. Em
	 * qualquer outro ponto a recusa é falha.
	 */
	async function readPage(
		query: Query,
		window: Window,
		number: number,
		firstPageSize: number,
	): Promise<DjenPage> {
		try {
			return await client.page(query.filter, window, number);
		} catch (error) {
			const confirming = number === 2 && firstPageSize < DJEN_PAGE_SIZE;
			const refused =
				error instanceof SourceError &&
				[400, 404, 422].includes(error.httpStatus ?? 0);
			if (!confirming || !refused) throw error;
			return { items: [], unreadable: [], received: 0, count: 0 };
		}
	}

	async function readWindow(
		ctx: RequestContext,
		cursor: Cursor,
		queries: readonly Query[],
		window: Window,
	): Promise<number> {
		const collected: Collected = { items: [], unreadable: [] };
		for (const query of queries) {
			const part = await readAll(query, window);
			if (!part) {
				const middle = addDays(
					window.from,
					Math.floor(daysBetween(window.from, window.to) / 2),
				);
				const first = { from: window.from, to: middle };
				const second = { from: addDays(middle, 1), to: window.to };
				return (
					(await readWindow(ctx, cursor, queries, first)) +
					(await readWindow(ctx, cursor, queries, second))
				);
			}
			collected.items.push(...part.items);
			collected.unreadable.push(...part.unreadable);
		}
		const prepared = await store.prepare(
			ctx,
			await store.pending(ctx, collected.items),
		);
		return db.run(ctx, async (uow) => {
			const added = await store.save(ctx, uow, "djen", prepared);
			await cursors.recordProblems(
				ctx,
				uow,
				"djen",
				collected.unreadable,
				collected.items.map((item) => item.externalId),
			);
			await cursors.advance(uow, cursor.id, window.to);
			return added;
		});
	}

	return {
		async run(ctx: RequestContext, cursorId: string, force: boolean) {
			const claimed = await cursors.claim(ctx, cursorId, force);
			if (!claimed) return;
			const { cursor } = claimed;
			await cursors.track(ctx, claimed, async () => {
				const queries = queriesFor(cursor);
				let added = 0;
				for (const window of windowsFor(cursor, today(clock.now()))) {
					added += await readWindow(ctx, cursor, queries, window);
				}
				return added;
			});
		},
	};
}

const keysOf = (page: DjenPage) => [
	...page.items.map((item) => item.externalId),
	...page.unreadable.map((item) => item.externalKey),
];

/** Primeiro o trecho que já foi lido, de uma vez; depois o novo, em períodos curtos para poder retomar. */
function windowsFor(cursor: Cursor, until: CivilDate): Window[] {
	const { coveredThrough, lastSuccessAt } = cursor;
	const deep = lastSuccessAt !== null && today(lastSuccessAt) < until;
	const deepFrom = addDays(until, -DEEP_LOOKBACK_DAYS);
	const usualFrom = coveredThrough
		? addDays(coveredThrough, -OVERLAP_DAYS)
		: addDays(until, -FIRST_LOOKBACK_DAYS);
	let from = deep && deepFrom < usualFrom ? deepFrom : usualFrom;
	let end = addDays(coveredThrough ?? from, WINDOW_DAYS - 1);
	const windows: Window[] = [];
	while (from <= until) {
		const to = end < until ? end : until;
		windows.push({ from, to });
		from = addDays(to, 1);
		end = addDays(from, WINDOW_DAYS - 1);
	}
	return windows;
}

function queriesFor(cursor: Cursor): Query[] {
	const { targetKey } = cursor;
	if (cursor.targetKind === "proceeding") {
		return [
			{
				filter: { cnjNumber: targetKey },
				answers: (item) => item.cnjNumber === targetKey,
				accepts: () => true,
			},
		];
	}
	const [state = "", number = ""] = targetKey.split(":");
	const target: OabTarget = { state, number, lawyerName: cursor.lawyerName };
	return oabQueries(number).map((query) => ({
		filter: { oabNumber: query.number, oabState: state },
		answers: (item) =>
			item.lawyers.some(
				(lawyer) =>
					lawyer.oabNumber === query.number && lawyer.oabState === state,
			),
		accepts: (item) =>
			!query.mustMatchName ||
			mentionsLawyer(item.lawyers, target, query.number),
	}));
}
