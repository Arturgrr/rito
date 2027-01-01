import type { ModuleDb } from "@rito/db";
import {
	assertHuman,
	type CivilDate,
	type RequestContext,
	today,
} from "@rito/module-kit";
import type { Clock } from "../../providers/clock-provider.ts";
import { NoticeRepository } from "../../repositories/notice-repository.ts";
import { assertOld, fingerprintOf } from "./notice-rules.ts";

/** Quantas publicações antigas seriam marcadas de uma vez, para a pessoa conferir antes. */
export class PreviewOlderNoticesUseCase {
	readonly #db: ModuleDb;
	readonly #clock: Clock;

	constructor(deps: { db: ModuleDb; clock: Clock }) {
		this.#db = deps.db;
		this.#clock = deps.clock;
	}

	async execute(ctx: RequestContext, availableThrough: CivilDate) {
		assertHuman(ctx, "notice.preview_older");
		assertOld(availableThrough, today(this.#clock.now()));
		const rows = await this.#db.run(ctx, ({ tx }) =>
			new NoticeRepository(tx).listUnhandledThrough(availableThrough),
		);
		const days = rows.map((row) => row.availableOn).sort();
		return {
			count: rows.length,
			firstAvailableOn: days[0] ?? null,
			lastAvailableOn: days.at(-1) ?? null,
			fingerprint: fingerprintOf(rows),
		};
	}
}
