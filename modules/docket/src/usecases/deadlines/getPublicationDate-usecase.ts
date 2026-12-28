import type { DeadlinesApi } from "@rito/contracts";
import type { ModuleDb } from "@rito/db";
import type { RequestContext } from "@rito/module-kit";
import { CourtClosureRepository } from "../../repositories/court-closure-repository.ts";
import { publicationDate } from "./deadline-calculation.ts";

type PublicationDate = DeadlinesApi["publicationDate"];

/** Data de publicação: primeiro dia útil depois da disponibilização no DJEN. */
export class GetPublicationDateUseCase {
	readonly #db: ModuleDb;

	constructor(deps: { db: ModuleDb }) {
		this.#db = deps.db;
	}

	async execute(
		ctx: RequestContext,
		{ courtCode, availableOn }: Parameters<PublicationDate>[1],
	): ReturnType<PublicationDate> {
		const closures = await this.#db.run(ctx, ({ tx }) =>
			new CourtClosureRepository(tx).listForCalculation(courtCode),
		);
		const { publishedOn, warnings } = publicationDate(
			courtCode,
			availableOn,
			closures,
		);
		return { publishedOn, warnings };
	}
}
