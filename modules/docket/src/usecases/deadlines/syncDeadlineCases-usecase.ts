import type { CaseSummary, CasesApi, ProceedingSummary } from "@rito/contracts";
import type { ModuleDb, UnitOfWork } from "@rito/db";
import type { RequestContext } from "@rito/module-kit";
import { CourtClosureRepository } from "../../repositories/court-closure-repository.ts";
import { DeadlineHistoryRepository } from "../../repositories/deadline-history-repository.ts";
import {
	type DeadlineRecord,
	DeadlineRepository,
	type DeadlineSelection,
} from "../../repositories/deadline-repository.ts";
import {
	changesBetween,
	moveTasks,
	publishChange,
} from "./deadline-changes.ts";
import {
	computeTerm,
	isReplaced,
	retitle,
} from "./notice-reading/notice-term.ts";
import { formatDate, withoutDateWarnings } from "./text.ts";

/** Rotina que confere todos os prazos pendentes. */
export const RECHECK_CASES = "recheck-cases";

interface NoticeLink {
	caseId: string | null;
	byPerson: boolean;
}

interface Target {
	caseId: string | null;
	criminal: boolean;
}

const MAX_ROUNDS = 5;

/**
 * Deixa cada prazo no caso certo e com a conta certa para a área dele.
 *
 * Não dá para travar o processo aqui, porque ele é de outro módulo. Por isso confere de novo DEPOIS de
 * gravar, até nada mudar: quem grava por último sempre confere por último, e um processo que mudou para
 * um caso sigiloso no meio do caminho não deixa prazo no caso antigo. Repetir não faz mal.
 */
export class SyncDeadlineCasesUseCase {
	readonly #db: ModuleDb;
	readonly #cases: CasesApi;

	constructor(deps: { db: ModuleDb; cases: CasesApi }) {
		this.#db = deps.db;
		this.#cases = deps.cases;
	}

	async execute(
		ctx: RequestContext,
		selection: DeadlineSelection,
	): Promise<void> {
		for (let round = 0; round < MAX_ROUNDS; round++) {
			const rows = await this.#db.run(ctx, ({ tx }) =>
				new DeadlineRepository(tx).listWithNoticeLink(selection),
			);
			const targets = await this.#findTargets(
				ctx,
				rows.map(({ row, linkedAt, linkedCaseId, linkedByPerson }) => ({
					row,
					link: linkedAt
						? { caseId: linkedCaseId, byPerson: linkedByPerson === true }
						: null,
				})),
			);
			const changes = rows.flatMap(({ row }) => {
				const target = targets.get(row.id);
				return target && needsChange(row, target) ? [{ row, target }] : [];
			});
			if (changes.length === 0) return;
			await this.#db.run(ctx, async (uow) => {
				for (const { row, target } of changes)
					await apply(ctx, uow, row, target);
			});
		}
		throw new Error("deadline case sync did not settle");
	}

	async #findTargets(
		ctx: RequestContext,
		rows: readonly {
			row: DeadlineRecord;
			/** Nulo: a publicação nunca mudou de ligação. */
			link: NoticeLink | null;
		}[],
	): Promise<Map<string, Target>> {
		const known = new Map<string, CaseSummary>();
		const load = async (ids: (string | null)[]) => {
			const missing = [
				...new Set(ids.filter((id) => id !== null && !known.has(id))),
			].filter((id) => id !== null);
			if (missing.length === 0) return;
			for (const item of await this.#cases.getByIds(ctx, missing)) {
				known.set(item.id, item);
			}
		};
		await load(rows.map(({ row }) => row.caseId));

		const proceedings = new Map<string, ProceedingSummary | null>();
		const caseIds = new Map<string, string | null>();
		for (const { row, link } of rows) {
			if (row.caseSetByPerson) {
				caseIds.set(row.id, row.caseId);
				continue;
			}
			if (link?.byPerson) {
				caseIds.set(row.id, link.caseId);
				continue;
			}
			const { cnjNumber } = row;
			const current = row.caseId ? known.get(row.caseId) : undefined;
			const stillThere = current?.proceedings.some(
				(item) => item.cnjNumber === cnjNumber,
			);
			if (stillThere) {
				caseIds.set(row.id, row.caseId);
				continue;
			}
			if (cnjNumber && !proceedings.has(cnjNumber)) {
				proceedings.set(
					cnjNumber,
					await this.#cases.findProceedingByCnj(ctx, cnjNumber),
				);
			}
			const proceeding = cnjNumber ? proceedings.get(cnjNumber) : null;
			caseIds.set(row.id, (proceeding ?? link ?? row).caseId);
		}
		await load([...caseIds.values()]);
		return new Map(
			[...caseIds].map(([id, caseId]) => [
				id,
				{
					caseId,
					criminal: caseId !== null && known.get(caseId)?.area === "criminal",
				},
			]),
		);
	}
}

const isPending = (row: DeadlineRecord) =>
	row.status === "proposed" || row.status === "open";

function needsRecalculation(row: DeadlineRecord, target: Target): boolean {
	return (
		isPending(row) &&
		row.calculation?.term !== undefined &&
		row.calculation.criminalCase !== target.criminal
	);
}

function needsChange(row: DeadlineRecord, target: Target): boolean {
	return row.caseId !== target.caseId || needsRecalculation(row, target);
}

async function apply(
	ctx: RequestContext,
	uow: UnitOfWork,
	seen: DeadlineRecord,
	target: Target,
): Promise<void> {
	const deadlines = new DeadlineRepository(uow.tx);
	const row = await deadlines.lockVersion(seen.id, seen.version);
	// Mudou desde a leitura: a próxima volta olha de novo.
	if (!row) return;
	const recalculated = needsRecalculation(row, target)
		? await recalculateRow(uow, row, target)
		: {};
	const visible =
		row.caseId !== target.caseId ||
		("warnings" in recalculated && recalculated.warnings !== row.warnings);
	const updated = await deadlines.update(row.id, {
		...recalculated,
		caseId: target.caseId,
		version: visible ? row.version + 1 : row.version,
	});
	if (!visible) return;
	await moveTasks(uow, row, target.caseId);
	await new DeadlineHistoryRepository(uow.tx).add({
		tenantId: ctx.tenantId,
		deadlineId: row.id,
		action: row.caseId === target.caseId ? "recalculated" : "case_linked",
		actorKind: "system",
		changes: changesBetween(row, updated),
	});
	if (isPending(row)) await publishChange(uow, row, updated);
}

/** Refaz a conta com a área do caso. Data que uma pessoa escolheu ou confirmou não muda: só avisa. */
async function recalculateRow(
	{ tx }: UnitOfWork,
	row: DeadlineRecord,
	{ criminal }: Target,
): Promise<
	Pick<
		Partial<DeadlineRecord>,
		"calculation" | "warnings" | "dueOn" | "title" | "dateSettled"
	>
> {
	const before = row.calculation;
	if (!before?.term) return {};
	const calculation = computeTerm(before.term, {
		criminalCase: criminal,
		closures: await new CourtClosureRepository(tx).listForCalculation(
			before.term.courtCode,
		),
	});
	if (isReplaced(row)) return { calculation, warnings: row.warnings };
	const { dueOn } = calculation.result;
	const why = criminal
		? "O caso deste prazo é de matéria penal, em que o prazo corre em dias corridos."
		: "O caso deste prazo não é de matéria penal.";
	const history = new DeadlineHistoryRepository(tx);
	if (row.status === "proposed" && !(await history.wasDateEdited(row.id))) {
		return {
			calculation,
			dueOn,
			title: retitle(row, { dueOn, calculation }),
			warnings:
				dueOn === row.dueOn
					? row.warnings
					: [
							`O vencimento mudou de ${formatDate(row.dueOn)} para ${formatDate(dueOn)}. ${why}`,
							...withoutDateWarnings(row.warnings),
						],
		};
	}
	return {
		calculation,
		dateSettled: row.dateSettled && dueOn >= row.dueOn,
		warnings:
			dueOn >= row.dueOn
				? row.warnings
				: [
						`${why} Pela conta, vence em ${formatDate(dueOn)}, antes da data escolhida. Confira.`,
						...withoutDateWarnings(row.warnings),
					],
	};
}
