import type { ModuleDb } from "@rito/db";
import {
	addDays,
	type CivilDate,
	daysBetween,
	type Logger,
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
import { type OabTarget, oabQueries, ownership } from "./oab.ts";
import {
	isOutage,
	isRefusal,
	SourceError,
	SourcePaused,
} from "./source-error.ts";
import type { SyncCursors } from "./sync-cursors.ts";
import type { Cursor } from "./sync-status.ts";
import type { ItemToCheck } from "./unreadable.ts";

/** Uma intimação de até 3 meses ainda pode ter prazo correndo (suspensão, prazo em dobro, recesso). */
const FIRST_LOOKBACK_DAYS = 90;
/** O tribunal pode publicar com atraso ou retificar: os últimos dias são sempre relidos. */
const OVERLAP_DAYS = 7;
/** Uma vez por dia relê mais longe, para achar publicação e cancelamento tardios. */
const DEEP_LOOKBACK_DAYS = 30;
/** Período gravado de uma vez. Se cair no meio, a próxima consulta continua do último gravado. */
const WINDOW_DAYS = 10;
/** Acima disto o período é dividido: página funda é onde a paginação do DJEN falha. */
const MAX_PAGES = 10;
const MAX_PAGES_ONE_DAY = 100;
/** Teto de `count`: neste valor ele não informa nada. */
const COUNT_CAP = 10_000;
/** Quantas vezes um período com páginas repetidas é dividido antes de desistir. */
const MAX_UNSTABLE_SPLITS = 2;

interface Window {
	from: CivilDate;
	to: CivilDate;
}
interface Query {
	filter: DjenFilter;
	/** Só mais uma grafia da mesma OAB: recusa do DJEN não é falha da consulta. */
	optional: boolean;
	classify(item: CourtCommunication): "accept" | "skip" | "unrelated";
}
/** O que uma execução já viu, somando consultas e períodos. */
interface Progress {
	seen: Set<string>;
	skipped: Set<string>;
	added: number;
}
interface Collected {
	items: CourtCommunication[];
	unreadable: ItemToCheck[];
	keys: Set<string>;
	skipped: string[];
}

/** O DJEN não atendeu ao filtro pedido. */
class FilterIgnored extends SourceError {}

export function createDjenSync(input: {
	db: ModuleDb;
	client: DjenClient;
	store: NoticeStore;
	cursors: SyncCursors;
	clock: Clock;
	logger: Logger;
}) {
	const { db, client, store, cursors, clock, logger } = input;

	/** Uma leitura das páginas de um período, ou o motivo de ela não servir. */
	async function readOnce(
		query: Query,
		window: Window,
	): Promise<Collected | "too_many" | "unstable"> {
		const divisible = window.from < window.to;
		const maxPages = divisible ? MAX_PAGES : MAX_PAGES_ONE_DAY;
		const result: Collected = {
			items: [],
			unreadable: [],
			keys: new Set(),
			skipped: [],
		};
		let received = 0;
		let firstPageSize = 0;
		for (let number = 1; number <= maxPages; number++) {
			const page = await readPage(query, window, number, firstPageSize);
			if (number === 1) firstPageSize = page.received;
			received += page.received;
			for (const key of keysOf(page)) result.keys.add(key);
			// Repetiu alguma: a ordem mudou entre as páginas, e outra pode ter sido pulada.
			if (result.keys.size < received) return "unstable";
			const classes = page.items.map(query.classify);
			if (classes.length >= 3 && classes.every((c) => c === "unrelated")) {
				throw new FilterIgnored(
					"O DJEN respondeu com publicações que não são da consulta feita.",
				);
			}
			for (const [index, item] of page.items.entries()) {
				if (classes[index] === "skip") result.skipped.push(item.externalId);
				else result.items.push(item);
			}
			result.unreadable.push(...page.unreadable);
			// Só acabou se a página veio vazia ou menor que a primeira. Uma primeira página com menos de 100 pode
			// ser o limite do servidor que diminuiu, então confirma com mais uma consulta: quase toda consulta
			// volta vazia já na primeira e não paga essa.
			const finished =
				page.received === 0 || (number > 1 && page.received < firstPageSize);
			if (!finished) continue;
			if (page.count > received && page.count < COUNT_CAP) {
				throw new SourceError(
					"O DJEN entregou menos publicações do que informou.",
				);
			}
			return result;
		}
		return "too_many";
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
			if (!confirming || !isRefusal(error)) throw error;
			return { items: [], unreadable: [], received: 0, count: 0 };
		}
	}

	/** Lê e grava um período de uma consulta, dividindo quando precisa. */
	async function readWindow(
		ctx: RequestContext,
		query: Query,
		window: Window,
		progress: Progress,
		unstableSplits = 0,
	): Promise<void> {
		let result = await readOnce(query, window);
		if (result === "unstable") result = await readOnce(query, window);
		if (typeof result === "string") {
			const splits = unstableSplits + (result === "unstable" ? 1 : 0);
			if (window.from === window.to || splits > MAX_UNSTABLE_SPLITS) {
				throw new SourceError(
					result === "unstable"
						? "O DJEN repetiu publicações entre as páginas: não dá para garantir que veio tudo."
						: "Há publicações demais num único dia para ler por completo.",
				);
			}
			const middle = addDays(
				window.from,
				Math.floor(daysBetween(window.from, window.to) / 2),
			);
			const first = { from: window.from, to: middle };
			const second = { from: addDays(middle, 1), to: window.to };
			await readWindow(ctx, query, first, progress, splits);
			await readWindow(ctx, query, second, progress, splits);
			return;
		}
		const { items, unreadable, keys, skipped } = result;
		const prepared = await store.prepare(ctx, await store.pending(ctx, items));
		progress.added += await db.run(ctx, async (uow) => {
			const added = await store.save(ctx, uow, "djen", prepared);
			await cursors.recordProblems(ctx, uow, "djen", {
				kind: "unreadable",
				items: unreadable,
				readable: [...items.map((item) => item.externalId), ...skipped],
			});
			return added;
		});
		for (const key of keys) progress.seen.add(key);
		for (const key of skipped) progress.skipped.add(key);
	}

	/**
	 * Publicação ativa que já veio por este alvo e agora não veio: ou a resposta está incompleta, ou o tribunal
	 * a retirou. O Rito não sabe qual, então não dá o período por lido até ela voltar ou alguém conferir.
	 */
	async function assertNothingVanished(
		ctx: RequestContext,
		cursor: Cursor,
		window: Window,
		progress: Progress,
	) {
		const known = await store.knownActive(ctx, targetOf(cursor), window);
		const missing = known.filter((item) => !progress.seen.has(item.key));
		if (missing.length === 0) return;
		const open = await db.run(ctx, (uow) =>
			cursors.recordProblems(ctx, uow, "djen", {
				kind: "missing",
				items: missing.map(({ key, ...summary }) => ({
					externalKey: key,
					reason: "o DJEN deixou de mostrar esta publicação",
					raw: JSON.stringify(summary),
				})),
				readable: [],
			}),
		);
		if (open === 0) return;
		throw new SourceError(
			"O DJEN deixou de mostrar publicação que já tinha mostrado: a resposta pode estar incompleta.",
		);
	}

	/** `null` se deu certo. Falha da fonte inteira ou do próprio Rito interrompe a execução. */
	async function attempt(work: () => Promise<void>): Promise<unknown> {
		try {
			await work();
			return null;
		} catch (error) {
			const local =
				error instanceof SourceError &&
				!isOutage(error) &&
				!(error instanceof SourcePaused);
			if (!local) throw error;
			return error;
		}
	}

	return {
		async run(ctx: RequestContext, cursorId: string, force: boolean) {
			const claimed = await cursors.claim(ctx, cursorId, force);
			if (!claimed) return;
			const { cursor } = claimed;
			await cursors.track(ctx, claimed, async () => {
				const queries = queriesFor(cursor);
				const progress: Progress = {
					seen: new Set(),
					skipped: new Set(),
					added: 0,
				};
				// Um período ou uma grafia com problema não impede de gravar o resto, mas a marca de "lido até"
				// para antes do primeiro problema.
				let failure: unknown = null;
				for (const window of windowsFor(cursor, today(clock.now()))) {
					let windowFailure: unknown = null;
					for (const query of queries) {
						const error = await attempt(() =>
							readWindow(ctx, query, window, progress),
						);
						const tolerated =
							query.optional &&
							(isRefusal(error) || error instanceof FilterIgnored);
						if (error && !tolerated) windowFailure ??= error;
					}
					windowFailure ??= await attempt(() =>
						assertNothingVanished(ctx, cursor, window, progress),
					);
					failure ??= windowFailure;
					if (!failure) await cursors.advance(ctx, cursor.id, window);
				}
				if (progress.skipped.size > 0) {
					logger.warn(
						{ cursorId: cursor.id, externalIds: [...progress.skipped] },
						"notices of a similar OAB number were left out",
					);
				}
				if (failure) throw failure;
				return { added: progress.added, skipped: progress.skipped.size };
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

function targetOf(cursor: Cursor): { cnjNumber: string } | OabTarget {
	if (cursor.targetKind === "proceeding") {
		return { cnjNumber: cursor.targetKey };
	}
	const [state = "", number = ""] = cursor.targetKey.split(":");
	return { state, number, lawyerName: cursor.lawyerName };
}

function queriesFor(cursor: Cursor): Query[] {
	const target = targetOf(cursor);
	if ("cnjNumber" in target) {
		return [
			{
				filter: target,
				optional: false,
				classify: (item) =>
					item.cnjNumber === target.cnjNumber ? "accept" : "unrelated",
			},
		];
	}
	return oabQueries(target.number).map(({ number, optional }) => ({
		filter: { oabNumber: number, oabState: target.state },
		optional,
		classify: (item) => {
			const owner = ownership(item.lawyers, target);
			if (owner === "homonym") return "skip";
			return owner === "unrelated" ? "unrelated" : "accept";
		},
	}));
}
