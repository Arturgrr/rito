import {
	assertHuman,
	type CivilDate,
	type RequestContext,
} from "@rito/module-kit";
import type { CourtClosureRepository } from "../../repositories/court-closure-repository.ts";
import {
	type DeadlineRecord,
	type NewDeadlineRecord,
	PENDING,
	type StoredCalculation,
} from "../../repositories/deadline-repository.ts";
import {
	type ChangeDeadlineDeps,
	changeDeadline,
	recheckCase,
} from "./change-deadline.ts";
import { type DateChoice, resolveDate } from "./date-choice.ts";
import { moveTasks, publishChange } from "./deadline-changes.ts";
import type { DeadlineView } from "./deadline-views.ts";
import {
	calculateUnsure,
	hasOpenCounting,
	retitle,
} from "./notice-reading/notice-term.ts";
import type { SyncDeadlineCasesUseCase } from "./syncDeadlineCases-usecase.ts";
import { formatDate, withoutDateWarnings } from "./text.ts";

interface Deps extends ChangeDeadlineDeps {
	syncDeadlineCases: SyncDeadlineCasesUseCase;
}

export interface DeadlineEdit extends DateChoice {
	version: number;
	title?: string | undefined;
	notes?: string | null | undefined;
	caseId?: string | null | undefined;
	/**
	 * A pessoa conferiu se os dias são úteis ou corridos. O formulário já vem preenchido, então sem isto a
	 * dúvida da conta anterior continua, com a data mais cedo e o aviso.
	 */
	countingConfirmed?: boolean | undefined;
	reason?: string | undefined;
}

export class UpdateDeadlineUseCase {
	readonly #deps: Deps;

	constructor(deps: Deps) {
		this.#deps = deps;
	}

	async execute(
		ctx: RequestContext,
		id: string,
		data: DeadlineEdit,
	): Promise<DeadlineView> {
		assertHuman(ctx, "deadline.edit");
		const { db, cases } = this.#deps;
		if (data.caseId) await cases.require(ctx, data.caseId);
		const date =
			data.dueOn || data.calculation ? await resolveDate(db, ctx, data) : null;
		const view = await changeDeadline(this.#deps, ctx, id, {
			version: data.version,
			from: PENDING,
			action: "edited",
			reason: data.reason ?? null,
			set: async (current, closures) => ({
				...(date && (await redate(closures, current, date, data))),
				...(data.title !== undefined &&
					data.title !== current.title && {
						title: data.title,
						titleSetByPerson: true,
					}),
				notes: data.notes === undefined ? current.notes : data.notes,
				caseId: data.caseId === undefined ? current.caseId : data.caseId,
				caseSetByPerson:
					current.caseSetByPerson ||
					(data.caseId !== undefined && data.caseId !== current.caseId),
			}),
			summary: (row) =>
				date
					? `Prazo alterado para ${formatDate(row.dueOn)}`
					: "Dados do prazo alterados",
			async after(row, uow, before) {
				await moveTasks(uow, before, row.caseId);
				await publishChange(uow, before, row);
			},
		});
		return data.caseId === undefined
			? view
			: recheckCase(this.#deps, ctx, view);
	}
}

/** Data nova escolhida por uma pessoa, com o que ainda sobrou de dúvida. */
async function redate(
	closures: CourtClosureRepository,
	current: DeadlineRecord,
	date: { dueOn: CivilDate; calculation: StoredCalculation | null },
	choice: DeadlineEdit,
): Promise<Partial<NewDeadlineRecord>> {
	const { dueOn } = date;
	const warnings = withoutDateWarnings(current.warnings);
	if (!date.calculation) {
		return {
			dueOn,
			warnings,
			title: retitle(current, { dueOn, calculation: null }),
			// O formulário devolve a data que já estava lá: isso não é escolha.
			dateSettled: current.dateSettled || dueOn !== current.dueOn,
		};
	}
	const { input } = date.calculation;
	const confirmed = choice.countingConfirmed === true;
	const calculation =
		!confirmed && current.calculation && hasOpenCounting(current.calculation)
			? calculateUnsure(
					input,
					await closures.listForCalculation(input.courtCode),
				)
			: date.calculation;
	return {
		dueOn,
		warnings,
		calculation,
		title: retitle(current, { dueOn, calculation }),
		computedDueOn: current.computedDueOn ?? calculation.result.dueOn,
		dateSettled:
			dueOn !== calculation.result.dueOn ||
			// Confirmar os dias não responde se o prazo para no recesso, a não ser que a pessoa tenha dito.
			(confirmed &&
				(calculation.result.alternative === null ||
					input.recess !== undefined)),
	};
}
