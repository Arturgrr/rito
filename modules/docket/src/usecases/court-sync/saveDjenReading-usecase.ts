import type { ModuleDb } from "@rito/db";
import type { RequestContext } from "@rito/module-kit";
import type { Clock } from "../../providers/clock-provider.ts";
import type { CourtCommunication } from "../../providers/djen-provider.ts";
import { NoticeCommunicationRepository } from "../../repositories/notice-communication-repository.ts";
import { NoticeRepository } from "../../repositories/notice-repository.ts";
import type { ProblemKind } from "../../repositories/sync-problem-repository.ts";
import type { PrepareNoticesUseCase } from "../notices/prepareNotices-usecase.ts";
import { saveCommunications } from "../notices/save-communications.ts";
import type { Collected } from "./djen-pages.ts";
import { closeProblems, recordProblems } from "./sync-problems.ts";
import type { ItemToCheck } from "./unreadable.ts";

/**
 * Grava, numa transação só, tudo o que uma leitura do DJEN trouxe: publicações, pendências e as pendências que se
 * encerram. Devolve quantas publicações são novas.
 */
export class SaveDjenReadingUseCase {
	readonly #db: ModuleDb;
	readonly #prepareNotices: PrepareNoticesUseCase;
	readonly #clock: Clock;

	constructor(deps: {
		db: ModuleDb;
		prepareNotices: PrepareNoticesUseCase;
		clock: Clock;
	}) {
		this.#db = deps.db;
		this.#prepareNotices = deps.prepareNotices;
		this.#clock = deps.clock;
	}

	async execute(
		ctx: RequestContext,
		cursorId: string,
		collected: Collected,
	): Promise<number> {
		const { certain, doubtful, others, unreadable, keys } = collected;
		if (keys.size === 0) return 0;
		const accepted = [...certain, ...doubtful];
		const prepared = await this.#prepareNotices.execute(
			ctx,
			await this.#pending(ctx, accepted),
			new Set(idsOf(doubtful)),
		);
		// A que já entrou por outra consulta é de outra advogada do escritório: não há o que conferir.
		const known = await this.#knownIds(ctx, others);
		const leftOut = others.filter((item) => !known.has(item.externalId));
		return this.#db.run(ctx, async (uow) => {
			const added = await saveCommunications(
				ctx,
				uow,
				"djen",
				prepared,
				this.#clock,
			);
			// Esta consulta tem certeza de que são do escritório, mesmo que outra tenha duvidado.
			await new NoticeRepository(uow.tx).confirmOwnership(idsOf(certain));
			await new NoticeCommunicationRepository(uow.tx).markFound(
				cursorId,
				idsOf(accepted),
			);
			const now = this.#clock.now();
			const record = (kind: ProblemKind, items: readonly ItemToCheck[]) =>
				recordProblems(ctx, uow, "djen", kind, items, now);
			const close = (kind: ProblemKind, keys: readonly string[]) =>
				closeProblems(uow, "djen", kind, keys, now);
			await record("unreadable", unreadable);
			await record("not_yours", leftOut.map(leftOutItem));
			await close("unreadable", [...idsOf(accepted), ...idsOf(others)]);
			await close("not_yours", idsOf(accepted));
			await close("missing", [...keys]);
			return added;
		});
	}

	/** Só o que é novo ou mudou desde a última leitura. */
	async #pending(
		ctx: RequestContext,
		items: readonly CourtCommunication[],
	): Promise<CourtCommunication[]> {
		const unique = new Map(items.map((item) => [item.externalId, item]));
		for (const row of await this.#stored(ctx, [...unique.keys()])) {
			const item = unique.get(row.externalId);
			if (item?.rawHash === row.rawHash && item.cancelled === row.cancelled) {
				unique.delete(row.externalId);
			}
		}
		// Da mais antiga para a mais nova, para a republicação achar a primeira.
		return [...unique.values()].sort(
			(a, b) =>
				a.availableOn.localeCompare(b.availableOn) ||
				Number(a.externalId) - Number(b.externalId),
		);
	}

	async #knownIds(ctx: RequestContext, items: readonly CourtCommunication[]) {
		const rows = await this.#stored(ctx, idsOf(items));
		return new Set(rows.map(({ externalId }) => externalId));
	}

	async #stored(ctx: RequestContext, externalIds: readonly string[]) {
		if (externalIds.length === 0) return [];
		return this.#db.run(ctx, ({ tx }) =>
			new NoticeCommunicationRepository(tx).listVersions("djen", externalIds),
		);
	}
}

const idsOf = (items: readonly CourtCommunication[]) =>
	items.map((item) => item.externalId);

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
