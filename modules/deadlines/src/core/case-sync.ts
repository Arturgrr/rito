import type { CaseSummary, CasesApi, ProceedingSummary } from "@rito/contracts";
import type { ModuleDb, UnitOfWork } from "@rito/db";
import type { RequestContext } from "@rito/module-kit";
import {
	and,
	eq,
	getColumns,
	inArray,
	isNotNull,
	or,
	type SQL,
	sql,
} from "drizzle-orm";
import {
	deadlineHistory,
	deadlines,
	noticeStates,
	type StoredCalculation,
} from "../persistence/schema.ts";
import { loadClosures } from "./closure-store.ts";
import {
	changesBetween,
	type DeadlineRow,
	moveTasks,
	publishChange,
} from "./deadline-changes.ts";
import { computeTerm, termLabel } from "./notice-term.ts";
import { formatDate, withoutDateWarnings } from "./text.ts";

export const RECHECK_CASES = "recheck-cases";
export const pendingDeadlines = inArray(deadlines.status, ["proposed", "open"]);

export type SyncCases = (
	ctx: RequestContext,
	where: SQL,
	/** Caso informado por outro módulo, para quando o processo não estiver cadastrado. */
	fallback?: { caseId: string | null },
) => Promise<void>;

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
export function createCaseSync(input: {
	db: ModuleDb;
	cases: CasesApi;
}): SyncCases {
	const { db, cases } = input;

	async function findTargets(
		ctx: RequestContext,
		rows: readonly {
			row: DeadlineRow;
			link: { caseId: string | null } | null;
		}[],
		fallback: { caseId: string | null } | undefined,
	): Promise<Map<string, Target>> {
		const known = new Map<string, CaseSummary>();
		const load = async (ids: (string | null)[]) => {
			const missing = [
				...new Set(ids.filter((id) => id !== null && !known.has(id))),
			].filter((id) => id !== null);
			if (missing.length === 0) return;
			for (const item of await cases.getByIds(ctx, missing)) {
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
			if (link) {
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
					await cases.findProceedingByCnj(ctx, cnjNumber),
				);
			}
			const proceeding = cnjNumber ? proceedings.get(cnjNumber) : null;
			caseIds.set(
				row.id,
				proceeding
					? proceeding.caseId
					: fallback
						? fallback.caseId
						: row.caseId,
			);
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

	return async (ctx, where, fallback) => {
		for (let round = 0; round < MAX_ROUNDS; round++) {
			const rows = await db.run(ctx, ({ tx }) =>
				tx
					.select({
						row: getColumns(deadlines),
						linkedAt: noticeStates.linkedAt,
						linkedCaseId: noticeStates.linkedCaseId,
					})
					.from(deadlines)
					.leftJoin(noticeStates, eq(noticeStates.noticeId, deadlines.noticeId))
					.where(
						and(
							where,
							or(isNotNull(deadlines.noticeId), isNotNull(deadlines.cnjNumber)),
						),
					)
					.orderBy(deadlines.id),
			);
			const targets = await findTargets(
				ctx,
				rows.map(({ row, linkedAt, linkedCaseId }) => ({
					row,
					link: linkedAt ? { caseId: linkedCaseId } : null,
				})),
				fallback,
			);
			const changes = rows.flatMap(({ row }) => {
				const target = targets.get(row.id);
				return target && needsChange(row, target) ? [{ row, target }] : [];
			});
			if (changes.length === 0) return;
			await db.run(ctx, async (uow) => {
				for (const { row, target } of changes)
					await apply(ctx, uow, row, target);
			});
		}
		throw new Error("deadline case sync did not settle");
	};
}

const isPending = (row: DeadlineRow) =>
	row.status === "proposed" || row.status === "open";

function needsRecalculation(row: DeadlineRow, target: Target): boolean {
	return (
		isPending(row) &&
		row.calculation?.term !== undefined &&
		row.calculation.criminalCase !== target.criminal
	);
}

function needsChange(row: DeadlineRow, target: Target): boolean {
	return row.caseId !== target.caseId || needsRecalculation(row, target);
}

async function apply(
	ctx: RequestContext,
	uow: UnitOfWork,
	seen: DeadlineRow,
	target: Target,
): Promise<void> {
	const { tx } = uow;
	const [row] = await tx
		.select()
		.from(deadlines)
		.where(and(eq(deadlines.id, seen.id), eq(deadlines.version, seen.version)))
		.for("update");
	// Mudou desde a leitura: a próxima volta olha de novo.
	if (!row) return;
	const recalculated = needsRecalculation(row, target)
		? await recalculateRow(uow, row, target)
		: {};
	const visible =
		row.caseId !== target.caseId ||
		("warnings" in recalculated && recalculated.warnings !== row.warnings);
	const [updated] = await tx
		.update(deadlines)
		.set({
			...recalculated,
			caseId: target.caseId,
			version: visible ? row.version + 1 : row.version,
		})
		.where(eq(deadlines.id, row.id))
		.returning();
	if (!updated) throw new Error("deadline case update failed");
	if (!visible) return;
	await moveTasks(tx, row, target.caseId);
	await tx.insert(deadlineHistory).values({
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
	row: DeadlineRow,
	{ criminal }: Target,
): Promise<
	Pick<Partial<DeadlineRow>, "calculation" | "warnings" | "dueOn" | "title">
> {
	const before = row.calculation;
	if (!before?.term) return {};
	const calculation = computeTerm(before.term, {
		criminalCase: criminal,
		closures: await loadClosures(tx, before.term.courtCode),
	});
	const { dueOn } = calculation.result;
	const why = criminal
		? "O caso deste prazo é de matéria penal, em que o prazo corre em dias corridos."
		: "O caso deste prazo não é de matéria penal.";
	if (row.status === "proposed" && !(await dateWasEdited(tx, row.id))) {
		return {
			calculation,
			dueOn,
			title: retitle(row.title, before, calculation),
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
		warnings:
			dueOn >= row.dueOn
				? row.warnings
				: [
						`${why} Pela conta, vence em ${formatDate(dueOn)}, antes da data escolhida. Confira.`,
						...withoutDateWarnings(row.warnings),
					],
	};
}

/** "Contestação: 15 dias úteis" vira "Contestação: 15 dias corridos"; título escrito por pessoa fica. */
function retitle(
	title: string,
	before: StoredCalculation,
	after: StoredCalculation,
): string {
	const label = termLabel(before);
	return title.endsWith(`: ${label}`)
		? `${title.slice(0, -label.length)}${termLabel(after)}`
		: title;
}

async function dateWasEdited(
	tx: UnitOfWork["tx"],
	deadlineId: string,
): Promise<boolean> {
	const found = await tx
		.select({ id: deadlineHistory.id })
		.from(deadlineHistory)
		.where(
			and(
				eq(deadlineHistory.deadlineId, deadlineId),
				eq(deadlineHistory.action, "edited"),
				sql`(${deadlineHistory.changes} -> 'dueOn' is not null or ${deadlineHistory.changes} -> 'calculatedDueOn' is not null)`,
			),
		)
		.limit(1);
	return found.length > 0;
}
