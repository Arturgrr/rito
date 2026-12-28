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
/** A partir da terceira tentativa com falha, procura os dias que falham para os outros não esperarem por eles. */
const FAILURES_BEFORE_ISOLATING = 2;
/** Dias seguidos com falha: não é um dia ruim, é a consulta inteira. */
const MAX_BAD_DAYS_IN_A_ROW = 3;
/** Quedas seguidas toleradas ao procurar o dia ruim. Menos que o disjuntor, que pararia todos os alvos. */
const MAX_OUTAGES_IN_A_ROW = 4;

interface Window {
	from: CivilDate;
	to: CivilDate;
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
	seen: Set<string>;
	added: number;
	/** Já falhou várias vezes: tolera queda num período para tentar os outros. */
	isolating: boolean;
	outagesInRow: number;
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
		let reordered = false;
		for (let number = 1; number <= maxPages; number++) {
			const page = await readPage(
				query,
				window,
				number,
				firstPageSize,
				progress,
			);
			if (number === 1) firstPageSize = page.received;
			received += page.received;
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
			if (page.count > received && page.count < COUNT_CAP) {
				throw new SourceError(
					"O DJEN entregou menos publicações do que informou.",
				);
			}
			return "complete";
		}
		return reordered ? "unstable" : "too_many";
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
		progress: Progress,
	): Promise<DjenPage> {
		try {
			const page = await client.page(query.filter, window, number);
			progress.outagesInRow = 0;
			return page;
		} catch (error) {
			if (isOutage(error)) progress.outagesInRow += 1;
			const confirming = number === 2 && firstPageSize < DJEN_PAGE_SIZE;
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
			{ from: window.from, to: middle },
			{ from: addDays(middle, 1), to: window.to },
		]) {
			const error = await attempt(progress, () =>
				readWindow(ctx, query, half, progress, splits),
			);
			failure ??= error;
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
			await cursors.recordProblems(ctx, uow, "djen", {
				kind: "unreadable",
				items: [...unreadable, ...leftOut.map(leftOutItem)],
				readable: idsOf(accepted),
			});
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

	/**
	 * `null` se deu certo. Sobe o que interrompe a execução: erro do próprio Rito, fonte em pausa ou fora do ar.
	 * Ao procurar um dia ruim, uma queda isolada ainda não prova que a fonte inteira caiu.
	 */
	async function attempt(
		progress: Progress,
		work: () => Promise<void>,
	): Promise<SourceError | null> {
		try {
			await work();
			return null;
		} catch (error) {
			if (!(error instanceof SourceError) || error instanceof SourcePaused) {
				throw error;
			}
			const tolerable =
				progress.isolating && progress.outagesInRow < MAX_OUTAGES_IN_A_ROW;
			if (isOutage(error) && !tolerable) throw error;
			return error;
		}
	}

	/** Todas as consultas do alvo num período. Uma com problema não impede as outras de gravar. */
	async function readAll(
		ctx: RequestContext,
		queries: readonly Query[],
		window: Window,
		progress: Progress,
	): Promise<SourceError | null> {
		let failure: SourceError | null = null;
		for (const query of queries) {
			const error = await attempt(progress, () =>
				readWindow(ctx, query, window, progress),
			);
			const tolerated =
				query.optional && (isRefusal(error) || error instanceof FilterIgnored);
			if (error && !tolerated) failure ??= error;
			// As outras grafias cairiam igual e só apressariam o disjuntor.
			if (isOutage(error)) break;
		}
		return failure;
	}

	/**
	 * Relê dia a dia, do mais novo para o mais antigo, um período que continua falhando. Devolve `null` se todos
	 * os dias foram lidos, ou a falha dizendo quais dias faltam.
	 */
	async function isolate(
		ctx: RequestContext,
		queries: readonly Query[],
		window: Window,
		failure: SourceError,
		progress: Progress,
	): Promise<SourceError | null> {
		const stuck: CivilDate[] = [];
		let badInRow = 0;
		let reason = failure;
		for (let day = window.to; day >= window.from; day = addDays(day, -1)) {
			const error = await readAll(
				ctx,
				queries,
				{ from: day, to: day },
				progress,
			);
			badInRow = error ? badInRow + 1 : 0;
			if (!error) continue;
			if (badInRow === MAX_BAD_DAYS_IN_A_ROW) return failure;
			stuck.unshift(day);
			reason = error;
		}
		if (stuck.length === 0) return null;
		// Sem a marca de queda: outros dias foram lidos, então a fonte está no ar.
		return new SourceError(
			`Falta ler ${stuck.map(formatDate).join(", ")}. ${reason.message}`,
			{ cause: reason },
		);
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
					added: 0,
					isolating: cursor.failures >= FAILURES_BEFORE_ISOLATING,
					outagesInRow: 0,
				};
				const checkVanished = (window: Window) =>
					attempt(progress, () =>
						assertNothingVanished(ctx, cursor, window, progress),
					);
				// Um período com problema não impede de gravar os outros, mas a marca de "lido até" para antes do
				// primeiro problema.
				const windows = windowsFor(cursor, today(clock.now()));
				const unread = new Map<Window, SourceError>();
				const failures = new Map<Window, SourceError>();
				for (const window of windows) {
					const error = await readAll(ctx, queries, window, progress);
					if (error) unread.set(window, error);
					const failure = error ?? (await checkVanished(window));
					if (failure) failures.set(window, failure);
					if (failures.size === 0)
						await cursors.advance(ctx, cursor.id, window);
				}
				if (progress.isolating) {
					for (const [window, error] of [...unread].reverse()) {
						const failure =
							(await isolate(ctx, queries, window, error, progress)) ??
							(await checkVanished(window));
						if (failure) failures.set(window, failure);
						else failures.delete(window);
					}
				}
				for (const window of windows) {
					const failure = failures.get(window);
					if (failure) throw failure;
					await cursors.advance(ctx, cursor.id, window);
				}
				return progress.added;
			});
		},
	};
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

const formatDate = (date: CivilDate) => date.split("-").reverse().join("/");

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
