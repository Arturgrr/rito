import {
	addDays,
	type CivilDate,
	daysBetween,
	type RequestContext,
	today,
} from "@rito/module-kit";
import type { Clock } from "../../providers/clock-provider.ts";
import type { DjenProvider } from "../../providers/djen-provider.ts";
import type { SyncCursorRecord } from "../../repositories/sync-cursor-repository.ts";
import {
	type Collected,
	FilterIgnored,
	type Progress,
	readOnce,
} from "./djen-pages.ts";
import { type Query, queriesFor } from "./djen-queries.ts";
import { daysIn, OVERLAP_DAYS, type Window, without } from "./djen-windows.ts";
import type { SaveDjenReadingUseCase } from "./saveDjenReading-usecase.ts";
import { attempt, isOutage, isRefusal, SourceError } from "./source-error.ts";

/** Quantas vezes um período com páginas repetidas é dividido antes de desistir. */
const MAX_UNSTABLE_SPLITS = 2;
/** Quedas seguidas antes de conferir, com um dia que deveria responder, se o DJEN inteiro caiu. */
const OUTAGES_BEFORE_CHECKING = 2;

/** Dias que o DJEN não entrega para outros alvos: os primeiros suspeitos quando este falha. */
export interface StuckElsewhere {
	all: ReadonlySet<CivilDate>;
	/** Falharam para algum deles há pouco: pedir de novo só repetiria a resposta. */
	recent: ReadonlySet<CivilDate>;
}

/** Leitura de um alvo numa execução: as consultas dele, o que já se viu e a busca pelos dias que falham. */
export class DjenTargetReader {
	readonly #ctx: RequestContext;
	readonly #cursorId: string;
	readonly #queries: Query[];
	readonly #progress: Progress;
	readonly #hints: StuckElsewhere;
	readonly #djen: DjenProvider;
	readonly #saveDjenReading: SaveDjenReadingUseCase;
	readonly #clock: Clock;

	constructor(input: {
		ctx: RequestContext;
		cursor: SyncCursorRecord;
		progress: Progress;
		hints: StuckElsewhere;
		djen: DjenProvider;
		saveDjenReading: SaveDjenReadingUseCase;
		clock: Clock;
	}) {
		this.#ctx = input.ctx;
		this.#cursorId = input.cursor.id;
		this.#queries = queriesFor(input.cursor);
		this.#progress = input.progress;
		this.#hints = input.hints;
		this.#djen = input.djen;
		this.#saveDjenReading = input.saveDjenReading;
		this.#clock = input.clock;
	}

	/**
	 * Todas as consultas do alvo num período, e `null` se deu certo. Uma com problema não impede as outras de
	 * gravar. Depois de quedas seguidas confere se foi o DJEN inteiro que caiu, e aí desiste: não são dias ruins.
	 */
	async read(window: Window): Promise<SourceError | null> {
		const progress = this.#progress;
		const error = await this.#readQueries(window);
		if (progress.outagesInRow < OUTAGES_BEFORE_CHECKING) return error;
		const day = progress.goodDay ?? today(this.#clock.now());
		const down = await this.#readQueries({ from: day, to: day });
		if (isOutage(down)) throw down;
		return error;
	}

	/**
	 * Lê em volta dos dias que falham e os anota. Devolve a falha se nada respondeu: aí o problema é a consulta
	 * inteira, e não um dia.
	 */
	async readAround(
		window: Window,
		failure: SourceError,
	): Promise<SourceError | null> {
		const progress = this.#progress;
		const bad = new Map<CivilDate, string>();
		const suspects = daysIn(window, this.#hints.all);
		if (suspects.length > 0 && window.from < window.to) {
			for (const piece of without(window, suspects).reverse()) {
				await this.#check(piece, bad);
			}
			for (const day of suspects) {
				// O período falhou, e o suspeito acabou de falhar para outro alvo: não precisa perguntar de novo.
				if (this.#hints.recent.has(day)) {
					progress.assumed = true;
					bad.set(day, failure.message);
				} else await this.#check({ from: day, to: day }, bad);
			}
		} else if (progress.goodDay) {
			await this.#locate(window, bad);
		} else if (window.from < window.to) {
			// Nada respondeu ainda. As pontas dizem, com duas consultas, se é a consulta inteira.
			for (const day of [window.to, window.from]) {
				const error = await this.#readQueries({ from: day, to: day });
				if (error) bad.set(day, error.message);
			}
			if (!progress.goodDay) return failure;
			const [inner] = without(window, [window.from, window.to]);
			if (inner && bad.size > 0) await this.#check(inner, bad);
			else if (inner) await this.#locate(inner, bad);
		}
		if (!progress.goodDay) return failure;
		for (const [day, reason] of bad) progress.stuck.set(day, reason);
		return null;
	}

	/**
	 * Depois de uma queda, começa pelos dias mais novos: uma resposta boa libera o disjuntor para todos. Sem
	 * isso, um período com dia ruim faria o disjuntor abrir de novo a cada tentativa. Só a última conta.
	 */
	async probe(): Promise<void> {
		const now = today(this.#clock.now());
		const days = [0, -1, -OVERLAP_DAYS - 1]
			.map((offset) => addDays(now, offset))
			.filter((day) => !this.#progress.stuck.has(day));
		for (const [index, day] of days.entries()) {
			const suspect = index < days.length - 1;
			const error = await this.#readQueries({ from: day, to: day, suspect });
			if (!error) return;
			if (!suspect && isOutage(error)) throw error;
		}
	}

	async #readQueries(window: Window): Promise<SourceError | null> {
		let failure: SourceError | null = null;
		for (const query of this.#queries) {
			const error = await attempt(() => this.#readWindow(query, window));
			const tolerated =
				query.optional && (isRefusal(error) || error instanceof FilterIgnored);
			if (error && !tolerated) failure ??= error;
			// As outras grafias cairiam igual.
			if (isOutage(error)) break;
		}
		if (failure) this.#progress.failure = failure;
		else this.#progress.goodDay = window.to;
		return failure;
	}

	/** Lê um período de uma consulta, dividindo quando precisa. Grava tudo o que chega e só depois falha. */
	async #readWindow(
		query: Query,
		window: Window,
		unstableSplits = 0,
	): Promise<void> {
		let reading = await this.#readAndKeep(query, window);
		if (reading.outcome === "unstable") {
			reading = await this.#readAndKeep(query, window);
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
		const middle = middleOf(window);
		let failure: SourceError | null = null;
		for (const half of [
			{ ...window, to: middle },
			{ ...window, from: addDays(middle, 1) },
		]) {
			const error = await attempt(() => this.#readWindow(query, half, splits));
			failure ??= error;
			if (isOutage(error)) break;
		}
		if (failure) throw failure;
	}

	async #readAndKeep(query: Query, window: Window) {
		const reading = await readOnce(this.#djen, query, window, this.#progress);
		await this.#keep(reading.collected);
		return reading;
	}

	async #keep(collected: Collected) {
		this.#progress.added += await this.#saveDjenReading.execute(
			this.#ctx,
			this.#cursorId,
			collected,
		);
		for (const key of collected.keys) this.#progress.seen.add(key);
	}

	/** Acha, por metades e do mais novo para o mais antigo, os dias que falham num período que falhou. */
	async #locate(
		{ from, to }: Window,
		bad: Map<CivilDate, string>,
	): Promise<void> {
		if (from === to) {
			const error = await this.read({ from, to, suspect: true });
			if (error) bad.set(from, error.message);
			return;
		}
		const middle = middleOf({ from, to });
		const newer = { from: addDays(middle, 1), to };
		const older = { from, to: middle };
		// Se a metade nova respondeu, o problema só pode estar na outra.
		if (await this.#check(newer, bad)) await this.#locate(older, bad);
		else await this.#check(older, bad);
	}

	/** Lê um período suspeito e, se falhar, procura os dias. `true` se veio inteiro. */
	async #check(window: Window, bad: Map<CivilDate, string>): Promise<boolean> {
		const error = await this.read({ ...window, suspect: true });
		if (!error) return true;
		if (window.from === window.to) bad.set(window.from, error.message);
		else await this.#locate(window, bad);
		return false;
	}
}

const middleOf = ({ from, to }: Window) =>
	addDays(from, Math.floor(daysBetween(from, to) / 2));
