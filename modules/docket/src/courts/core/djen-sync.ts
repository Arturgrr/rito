import type { ModuleDb } from "@rito/db";
import {
	addDays,
	type CivilDate,
	daysBetween,
	type RequestContext,
	today,
} from "@rito/module-kit";
import type { ProblemKind } from "../../database/schema/index.ts";
import type { Clock } from "./clock.ts";
import {
	type CourtCommunication,
	DJEN_PAGE_SIZE,
	type DjenClient,
	type DjenFilter,
	type DjenPage,
	FORMAT_CHANGED,
} from "./djen-client.ts";
import type { NoticeStore } from "./notice-store.ts";
import { type OabTarget, oabQueries, ownership } from "./oab.ts";
import {
	isOutage,
	isRefusal,
	SourceError,
	SourcePaused,
} from "./source-error.ts";
import type { SyncCursors, SyncResult } from "./sync-cursors.ts";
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
/** Quedas seguidas antes de conferir, com um dia que deveria responder, se o DJEN inteiro caiu. */
const OUTAGES_BEFORE_CHECKING = 2;
/** Dias citados no aviso; o resto vira contagem. */
const MAX_DAYS_IN_MESSAGE = 5;

interface Window {
	from: CivilDate;
	to: CivilDate;
	/** Inclui dia que o DJEN não vem entregando: falha aqui é esperada. */
	suspect?: boolean;
}
interface Query {
	filter: DjenFilter;
	/** Só mais uma grafia da mesma OAB: recusa do DJEN não é falha da consulta. */
	optional: boolean;
	classify(
		item: CourtCommunication,
	): "certain" | "doubtful" | "other" | "unrelated";
}
/** O que uma execução já viu, somando consultas e períodos. */
interface Progress {
	cursorId: string;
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
interface Hints {
	all: ReadonlySet<CivilDate>;
	/** Falharam para outro alvo há pouco. */
	recent: ReadonlySet<CivilDate>;
}
interface Collected {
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
class FilterIgnored extends SourceError {}

export function createDjenSync(input: {
	db: ModuleDb;
	client: DjenClient;
	store: NoticeStore;
	cursors: SyncCursors;
	clock: Clock;
}) {
	const { db, client, store, cursors, clock } = input;

	/** Lê as páginas de um período. O que chegou volta sempre, mesmo que a leitura não sirva como completa. */
	async function readOnce(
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
			const outcome = await readPages(query, window, progress, collected);
			return { collected, outcome };
		} catch (error) {
			if (!(error instanceof SourceError)) throw error;
			return { collected, outcome: "failed", error };
		}
	}

	async function readPages(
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
		query: Query,
		window: Window,
		number: number,
		first: { firstPageSize: number; promisesMore: boolean },
		progress: Progress,
	): Promise<DjenPage> {
		try {
			const page = await client.page(query.filter, window, number);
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

	/** Lê um período de uma consulta, dividindo quando precisa. Grava tudo o que chega e só depois falha. */
	async function readWindow(
		ctx: RequestContext,
		query: Query,
		window: Window,
		progress: Progress,
		unstableSplits = 0,
	): Promise<void> {
		let reading = await readOnce(query, window, progress);
		await keep(ctx, reading.collected, progress);
		if (reading.outcome === "unstable") {
			reading = await readOnce(query, window, progress);
			await keep(ctx, reading.collected, progress);
		}
		if (reading.outcome === "failed") throw reading.error;
		if (reading.outcome === "complete") return;
		const unstable = reading.outcome === "unstable";
		const splits = unstableSplits + (unstable ? 1 : 0);
		if (window.from === window.to || splits > MAX_UNSTABLE_SPLITS) {
			throw new SourceError(
				unstable
					? "O DJEN repetiu publicações entre as páginas: não dá para garantir que veio tudo."
					: "Há publicações demais num único dia para ler por completo.",
			);
		}
		const middle = addDays(
			window.from,
			Math.floor(daysBetween(window.from, window.to) / 2),
		);
		let failure: SourceError | null = null;
		for (const half of [
			{ ...window, to: middle },
			{ ...window, from: addDays(middle, 1) },
		]) {
			const error = await attempt(() =>
				readWindow(ctx, query, half, progress, splits),
			);
			failure ??= error;
			if (isOutage(error)) break;
		}
		if (failure) throw failure;
	}

	async function keep(
		ctx: RequestContext,
		collected: Collected,
		progress: Progress,
	) {
		const { certain, doubtful, others, unreadable, keys } = collected;
		if (keys.size === 0) return;
		const idsOf = (items: readonly CourtCommunication[]) =>
			items.map((item) => item.externalId);
		const accepted = [...certain, ...doubtful];
		const prepared = await store.prepare(
			ctx,
			await store.pending(ctx, accepted),
			new Set(idsOf(doubtful)),
		);
		// A que já entrou por outra consulta é de outra advogada do escritório: não há o que conferir.
		const known = await store.knownKeys(ctx, idsOf(others));
		const leftOut = others.filter((item) => !known.has(item.externalId));
		progress.added += await db.run(ctx, async (uow) => {
			const added = await store.save(ctx, uow, "djen", prepared);
			await store.confirmOwnership(uow, idsOf(certain));
			await store.markFound(uow, progress.cursorId, idsOf(accepted));
			const record = (kind: ProblemKind, items: readonly ItemToCheck[]) =>
				cursors.recordProblems(ctx, uow, "djen", kind, items);
			const close = (kind: ProblemKind, keys: readonly string[]) =>
				cursors.closeProblems(uow, "djen", kind, keys);
			await record("unreadable", unreadable);
			await record("not_yours", leftOut.map(leftOutItem));
			await close("unreadable", [...idsOf(accepted), ...idsOf(others)]);
			await close("not_yours", idsOf(accepted));
			await close("missing", [...keys]);
			return added;
		});
		for (const key of keys) progress.seen.add(key);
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
		const known = await store.knownActive(ctx, cursor, window);
		const missing = known.filter(
			(item) =>
				!progress.seen.has(item.key) && !progress.stuck.has(item.availableOn),
		);
		if (missing.length === 0) return;
		const open = await db.run(ctx, (uow) =>
			cursors.recordProblems(
				ctx,
				uow,
				"djen",
				"missing",
				missing.map(({ key, ...summary }) => ({
					externalKey: key,
					reason: "o DJEN deixou de mostrar esta publicação",
					raw: JSON.stringify(summary),
				})),
			),
		);
		if (open === 0) return;
		throw new SourceError(
			"O DJEN deixou de mostrar publicação que já tinha mostrado: a resposta pode estar incompleta.",
		);
	}

	/** `null` se deu certo. Só sobe erro do próprio Rito e fonte em pausa. */
	async function attempt(
		work: () => Promise<void>,
	): Promise<SourceError | null> {
		try {
			await work();
			return null;
		} catch (error) {
			if (!(error instanceof SourceError) || error instanceof SourcePaused) {
				throw error;
			}
			return error;
		}
	}

	/** Leitura de um alvo: as consultas dele, o que já se viu e a busca pelos dias que falham. */
	function readerOf(
		ctx: RequestContext,
		cursor: Cursor,
		progress: Progress,
		/** Dias que o DJEN não entrega para outros alvos. */
		hints: Hints,
	) {
		const queries = queriesFor(cursor);

		/** Todas as consultas do alvo num período. Uma com problema não impede as outras de gravar. */
		async function read(window: Window): Promise<SourceError | null> {
			let failure: SourceError | null = null;
			for (const query of queries) {
				const error = await attempt(() =>
					readWindow(ctx, query, window, progress),
				);
				const tolerated =
					query.optional &&
					(isRefusal(error) || error instanceof FilterIgnored);
				if (error && !tolerated) failure ??= error;
				// As outras grafias cairiam igual.
				if (isOutage(error)) break;
			}
			if (failure) progress.failure = failure;
			else progress.goodDay = window.to;
			return failure;
		}

		/**
		 * Como `read`, mas depois de quedas seguidas confere se foi o DJEN inteiro que caiu, e aí desiste: não são
		 * dias ruins.
		 */
		async function tryRead(window: Window): Promise<SourceError | null> {
			const error = await read(window);
			if (progress.outagesInRow < OUTAGES_BEFORE_CHECKING) return error;
			const day = progress.goodDay ?? today(clock.now());
			const down = await read({ from: day, to: day });
			if (isOutage(down)) throw down;
			return error;
		}

		/** Acha, por metades e do mais novo para o mais antigo, os dias que falham num período que falhou. */
		async function locate(
			{ from, to }: Window,
			bad: Map<CivilDate, string>,
		): Promise<void> {
			if (from === to) {
				const error = await tryRead({ from, to, suspect: true });
				if (error) bad.set(from, error.message);
				return;
			}
			const middle = addDays(from, Math.floor(daysBetween(from, to) / 2));
			const newer = { from: addDays(middle, 1), to, suspect: true };
			const older = { from, to: middle, suspect: true };
			// Se a metade nova respondeu, o problema só pode estar na outra.
			if (await check(newer, bad)) await locate(older, bad);
			else await check(older, bad);
		}

		/** Lê um período suspeito e, se falhar, procura os dias. `true` se veio inteiro. */
		async function check(
			window: Window,
			bad: Map<CivilDate, string>,
		): Promise<boolean> {
			const error = await tryRead({ ...window, suspect: true });
			if (!error) return true;
			if (window.from === window.to) bad.set(window.from, error.message);
			else await locate(window, bad);
			return false;
		}

		/**
		 * Lê em volta dos dias que falham e os anota. Devolve a falha se nada respondeu: aí o problema é a consulta
		 * inteira, e não um dia.
		 */
		async function readAround(
			window: Window,
			failure: SourceError,
		): Promise<SourceError | null> {
			const bad = new Map<CivilDate, string>();
			const suspects = daysIn(window, hints.all);
			if (suspects.length > 0 && window.from < window.to) {
				for (const piece of without(window, suspects).reverse()) {
					await check(piece, bad);
				}
				for (const day of suspects) {
					// O período falhou, e o suspeito acabou de falhar para outro alvo: não precisa perguntar de novo.
					if (hints.recent.has(day)) {
						progress.assumed = true;
						bad.set(day, failure.message);
					} else await check({ from: day, to: day }, bad);
				}
			} else if (progress.goodDay) {
				await locate(window, bad);
			} else if (window.from < window.to) {
				// Nada respondeu ainda. As pontas dizem, com duas consultas, se é a consulta inteira.
				for (const day of [window.to, window.from]) {
					const error = await read({ from: day, to: day });
					if (error) bad.set(day, error.message);
				}
				if (!progress.goodDay) return failure;
				const [inner] = without(window, [window.from, window.to]);
				if (inner && bad.size > 0) await check(inner, bad);
				else if (inner) await locate(inner, bad);
			}
			if (!progress.goodDay) return failure;
			for (const [day, reason] of bad) progress.stuck.set(day, reason);
			return null;
		}

		/**
		 * Depois de uma queda, começa pelos dias mais novos: uma resposta boa libera o disjuntor para todos. Sem
		 * isso, um período com dia ruim faria o disjuntor abrir de novo a cada tentativa. Só a última conta.
		 */
		async function probe() {
			const now = today(clock.now());
			const days = [0, -1, -OVERLAP_DAYS - 1]
				.map((offset) => addDays(now, offset))
				.filter((day) => !progress.stuck.has(day));
			for (const [index, day] of days.entries()) {
				const suspect = index < days.length - 1;
				const error = await read({ from: day, to: day, suspect });
				if (!error) return;
				if (!suspect && isOutage(error)) throw error;
			}
		}

		return { read, tryRead, readAround, probe };
	}

	async function readTarget(
		ctx: RequestContext,
		cursor: Cursor,
		progress: Progress,
	): Promise<SyncResult> {
		const hints = await cursors.stuckElsewhere(ctx, cursor);
		const reader = readerOf(ctx, cursor, progress, hints);
		const checkVanished = (window: Window) =>
			attempt(() => assertNothingVanished(ctx, cursor, window, progress));
		const known = [...cursor.stuckDays];
		for (const day of known) {
			progress.stuck.set(day, "O DJEN não entrega este dia.");
		}
		const windows = windowsFor(cursor, today(clock.now()));
		// Um período com problema não impede de gravar os outros, mas a marca de "lido até" para antes do primeiro.
		const failures = new Map<Window, SourceError>();
		const unread: { window: Window; piece: Window; error: SourceError }[] = [];

		if (client.recovering) await reader.probe();
		for (const window of windows) {
			for (const piece of without(window, known)) {
				const suspect = daysIn(piece, hints.all).length > 0;
				const error = await reader.tryRead({ ...piece, suspect });
				if (error) unread.push({ window, piece, error });
			}
			if (unread.length > 0) continue;
			const vanished = await checkVanished(window);
			if (vanished) failures.set(window, vanished);
			if (failures.size > 0) continue;
			await cursors.advance(ctx, cursor.id, window, [...progress.stuck.keys()]);
		}
		// Se nada respondeu num período, não adianta procurar nos outros: ficam todos com a falha.
		let gaveUp = false;
		for (const { window, piece, error } of unread.reverse()) {
			gaveUp ||= (await reader.readAround(piece, error)) !== null;
			if (gaveUp) failures.set(window, error);
		}
		// Por último e um a um: os dias que já se sabia que falham.
		const retry = known.some((day) => !hints.recent.has(day));
		if (known.length > 0 && !retry) progress.assumed = true;
		for (const day of retry ? known : []) {
			const error = await reader.tryRead({ from: day, to: day, suspect: true });
			if (error) progress.stuck.set(day, error.message);
			else progress.stuck.delete(day);
		}
		const stuck = [...progress.stuck.keys()].sort();
		if (known.length + stuck.length > 0)
			await cursors.saveStuckDays(ctx, cursor.id, stuck, !progress.assumed);
		for (const window of windows) {
			const failure = failures.get(window) ?? (await checkVanished(window));
			if (failure) throw failure;
			await cursors.advance(ctx, cursor.id, window, stuck);
		}
		if (stuck.length === 0) return { added: progress.added, incomplete: null };
		return {
			added: progress.added,
			incomplete: {
				error: new SourceError(
					stuckMessage(stuck, progress.stuck),
					progress.failure
						? {
								cause: progress.failure,
								httpStatus: progress.failure.httpStatus,
							}
						: {},
				),
				// Dia que falhou agora, e só para este alvo, pode ter sido um tropeço.
				retrySoon: stuck.some(
					(day) => !known.includes(day) && !hints.all.has(day),
				),
			},
		};
	}

	return {
		async run(ctx: RequestContext, cursorId: string, force: boolean) {
			const claimed = await cursors.claim(ctx, cursorId, force);
			if (!claimed) return;
			await cursors.track(ctx, claimed, async () => {
				const progress: Progress = {
					cursorId,
					seen: new Set(),
					added: 0,
					outagesInRow: 0,
					goodDay: null,
					stuck: new Map(),
					failure: null,
					assumed: false,
				};
				try {
					return await readTarget(ctx, claimed.cursor, progress);
				} catch (error) {
					if (error instanceof SourcePaused && progress.failure) {
						throw progress.failure;
					}
					throw error;
				}
			});
		},
	};
}

function stuckMessage(
	days: readonly CivilDate[],
	reasons: ReadonlyMap<CivilDate, string>,
): string {
	const named = days
		.slice(0, MAX_DAYS_IN_MESSAGE)
		.map((day) => day.split("-").reverse().join("/"))
		.join(", ");
	const others = days.length - MAX_DAYS_IN_MESSAGE;
	const rest = others > 0 ? ` e mais ${others} dia(s)` : "";
	return `Falta ler ${named}${rest}. ${reasons.get(days.at(-1) ?? "") ?? ""}`.trim();
}

const daysIn = (window: Window, days: Iterable<CivilDate>) =>
	[...days].filter((day) => day >= window.from && day <= window.to).sort();

/** O período sem estes dias, em pedaços, do mais antigo para o mais novo. */
function without(window: Window, days: Iterable<CivilDate>): Window[] {
	const pieces: Window[] = [];
	let { from } = window;
	for (const day of daysIn(window, days)) {
		if (from < day) pieces.push({ from, to: addDays(day, -1) });
		from = addDays(day, 1);
	}
	if (from <= window.to) pieces.push({ from, to: window.to });
	return pieces;
}

/** Vai para as pendências: a pessoa vê de quem é e, se for dela, cadastra à mão. */
const leftOutItem = (item: CourtCommunication): ItemToCheck => ({
	externalKey: item.externalId,
	reason:
		"o número da OAB é igual ao seu, mas com outra letra e outro nome. O Rito não incluiu a publicação",
	raw: JSON.stringify(
		{
			tribunal: item.courtCode,
			processo: item.cnjNumber ?? item.rawNumber,
			disponibilizacao: item.availableOn,
			orgao: item.court,
			advogados: item.lawyers,
			texto: item.text,
		},
		null,
		2,
	).slice(0, 50_000),
});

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
					item.cnjNumber === target.cnjNumber ? "certain" : "unrelated",
			},
		];
	}
	return oabQueries(target).map(({ number, optional }) => ({
		filter: { oabNumber: number, oabState: target.state },
		optional,
		classify: (item) => ownership(item.lawyers, target),
	}));
}
