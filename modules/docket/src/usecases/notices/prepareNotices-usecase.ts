import type {
	CasesApi,
	DeadlinesApi,
	ProceedingSummary,
} from "@rito/contracts";
import {
	addDays,
	type CivilDate,
	type Logger,
	type RequestContext,
	weekday,
} from "@rito/module-kit";
import type { CourtCommunication } from "../../providers/djen-provider.ts";
import type { PreparedCommunication } from "./notice-records.ts";
import type { SealProceedingUseCase } from "./sealProceeding-usecase.ts";

/** Data de publicação, calculada pelo assunto de prazos. */
export interface PublicationDate {
	execute: DeadlinesApi["publicationDate"];
}

/**
 * Consulta os outros módulos ANTES da transação de gravação. O processo em segredo é fechado já aqui,
 * para a publicação nunca ficar visível a agente entre a gravação e o fechamento.
 */
export class PrepareNoticesUseCase {
	readonly #cases: CasesApi;
	readonly #publicationDate: PublicationDate;
	readonly #sealProceeding: SealProceedingUseCase;
	readonly #logger: Logger;

	constructor(deps: {
		cases: CasesApi;
		publicationDate: PublicationDate;
		sealProceeding: SealProceedingUseCase;
		logger: Logger;
	}) {
		this.#cases = deps.cases;
		this.#publicationDate = deps.publicationDate;
		this.#sealProceeding = deps.sealProceeding;
		this.#logger = deps.logger;
	}

	async execute(
		ctx: RequestContext,
		items: readonly CourtCommunication[],
		doubtful: ReadonlySet<string> = new Set(),
	): Promise<PreparedCommunication[]> {
		const dates = new Map<
			string,
			{ publishedOn: CivilDate; dateWarnings: string[] }
		>();
		const proceedings = new Map<string, ProceedingSummary | null>();
		const sealed = new Map<string, boolean>();
		const prepared: PreparedCommunication[] = [];
		for (const item of items) {
			const { courtCode, availableOn, cnjNumber } = item;
			const key = `${courtCode} ${availableOn}`;
			const date =
				dates.get(key) ??
				(await this.#publishedOn(ctx, courtCode, availableOn));
			dates.set(key, date);
			if (cnjNumber && !proceedings.has(cnjNumber)) {
				proceedings.set(cnjNumber, await this.#findProceeding(ctx, cnjNumber));
			}
			const proceeding = cnjNumber
				? (proceedings.get(cnjNumber) ?? null)
				: null;
			if (item.secret && proceeding && !sealed.has(proceeding.id)) {
				sealed.set(proceeding.id, await this.#trySeal(ctx, proceeding));
			}
			prepared.push({
				item,
				...date,
				proceeding,
				ownershipDoubtful: doubtful.has(item.externalId),
				sealReported:
					item.secret &&
					proceeding !== null &&
					sealed.get(proceeding.id) === true,
			});
		}
		return prepared;
	}

	/**
	 * Se o cálculo de prazos falhar, a publicação não pode se perder: usa a data mais cedo possível e avisa.
	 */
	async #publishedOn(
		ctx: RequestContext,
		courtCode: string,
		availableOn: CivilDate,
	) {
		try {
			const result = await this.#publicationDate.execute(ctx, {
				courtCode,
				availableOn,
			});
			return {
				publishedOn: result.publishedOn,
				dateWarnings: result.warnings,
			};
		} catch (error) {
			this.#logger.error(
				{ err: error, courtCode },
				"publication date unavailable",
			);
			let day = addDays(availableOn, 1);
			while (weekday(day) === 0 || weekday(day) === 6) day = addDays(day, 1);
			return {
				publishedOn: day,
				dateWarnings: [
					"Data de publicação calculada sem o calendário do tribunal: pode haver feriado. Confira.",
				],
			};
		}
	}

	async #findProceeding(ctx: RequestContext, cnj: string) {
		try {
			return await this.#cases.findProceedingByCnj(ctx, cnj);
		} catch (error) {
			// Sem vínculo a publicação ainda aparece; a rotina vincula depois.
			this.#logger.error({ err: error }, "proceeding lookup failed");
			return null;
		}
	}

	/** A falha não derruba a gravação: a rotina avisa de novo o módulo de casos. */
	async #trySeal(
		ctx: RequestContext,
		proceeding: ProceedingSummary,
	): Promise<boolean> {
		try {
			await this.#sealProceeding.execute(ctx, proceeding);
			return true;
		} catch (error) {
			this.#logger.error({ err: error }, "could not seal proceeding");
			return false;
		}
	}
}
