import type { ModuleDb } from "@rito/db";
import {
	AppError,
	assertHuman,
	assertRole,
	daysBetween,
	type RequestContext,
} from "@rito/module-kit";
import {
	type CourtClosureRecord,
	CourtClosureRepository,
} from "../../repositories/court-closure-repository.ts";
import { formatDate } from "../deadlines/text.ts";

export type CourtClosureInput = Pick<
	CourtClosureRecord,
	| "courtCode"
	| "locality"
	| "startsOn"
	| "endsOn"
	| "kind"
	| "reason"
	| "source"
>;

/** Adia prazos futuros, por isso só dono ou administrador cadastra. */
export class CreateCourtClosureUseCase {
	readonly #db: ModuleDb;

	constructor(deps: { db: ModuleDb }) {
		this.#db = deps.db;
	}

	async execute(
		ctx: RequestContext,
		input: CourtClosureInput,
	): Promise<CourtClosureRecord> {
		assertHuman(ctx, "court_closure.create");
		assertRole(ctx, ["owner", "admin"]);
		const length = daysBetween(input.startsOn, input.endsOn);
		if (length < 0 || length > 60) {
			throw new AppError(
				"invalid_input",
				"O fim deve ser igual ou depois do início, com no máximo 60 dias.",
			);
		}
		const { userId } = ctx.actor;
		return this.#db.run(ctx, async ({ tx, audit }) => {
			const row = await new CourtClosureRepository(tx).create({
				...input,
				tenantId: ctx.tenantId,
				createdByUserId: userId,
			});
			await audit({
				action: "court_closure.created",
				entityType: "court_closure",
				entityId: row.id,
				summary: `Feriado ou suspensão no ${row.courtCode} de ${formatDate(row.startsOn)} a ${formatDate(row.endsOn)} cadastrado.`,
			});
			return row;
		});
	}
}
