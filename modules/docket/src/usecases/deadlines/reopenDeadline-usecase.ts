import { assertHuman, type RequestContext } from "@rito/module-kit";
import type { CourtClosureRepository } from "../../repositories/court-closure-repository.ts";
import type {
	DeadlineRecord,
	NewDeadlineRecord,
} from "../../repositories/deadline-repository.ts";
import {
	type ChangeDeadlineDeps,
	changeDeadline,
	recheckCase,
} from "./change-deadline.ts";
import { publishChange } from "./deadline-changes.ts";
import type { DeadlineView } from "./deadline-views.ts";
import { earlierNow } from "./notice-reading/notice-term.ts";
import type { SyncDeadlineCasesUseCase } from "./syncDeadlineCases-usecase.ts";
import { formatDate, withoutDateWarnings } from "./text.ts";

interface Deps extends ChangeDeadlineDeps {
	syncDeadlineCases: SyncDeadlineCasesUseCase;
}

/** Volta para onde estava: se ninguém confirmou a data, volta a ser proposta. */
export class ReopenDeadlineUseCase {
	readonly #deps: Deps;

	constructor(deps: Deps) {
		this.#deps = deps;
	}

	async execute(
		ctx: RequestContext,
		id: string,
		data: { version: number; reason?: string | undefined },
	): Promise<DeadlineView> {
		assertHuman(ctx, "deadline.reopen");
		const view = await changeDeadline(this.#deps, ctx, id, {
			version: data.version,
			from: ["done", "dismissed"],
			action: "reopened",
			reason: data.reason ?? null,
			set: async (current, closures) => ({
				...(await recheckClosures(closures, current)),
				status: current.confirmedByUserId ? "open" : "proposed",
				closedAt: null,
				closedByUserId: null,
				closingNote: null,
			}),
			summary: (row) => `Prazo de ${formatDate(row.dueOn)} reaberto`,
			after: (row, uow, before) => publishChange(uow, before, row),
		});
		return recheckCase(this.#deps, ctx, view);
	}
}

/** Feriado apagado enquanto o prazo estava encerrado não avisou ninguém: confere na volta. */
async function recheckClosures(
	closures: CourtClosureRepository,
	row: DeadlineRecord,
): Promise<Partial<NewDeadlineRecord>> {
	if (!row.calculation) return {};
	const earlier = earlierNow(
		row,
		await closures.listForCalculation(row.calculation.input.courtCode),
	);
	if (!earlier) return {};
	return {
		calculation: earlier.calculation,
		dateSettled: false,
		warnings: [
			`Os feriados cadastrados mudaram enquanto este prazo estava encerrado. Agora a conta dá ${formatDate(earlier.dueOn)}. Confira e altere a data.`,
			...withoutDateWarnings(row.warnings),
		],
	};
}
