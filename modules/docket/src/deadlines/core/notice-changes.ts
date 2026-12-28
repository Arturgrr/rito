import { deadlineProposed, type noticeChanged } from "@rito/contracts";
import type { UnitOfWork } from "@rito/db";
import type { CivilDate, RequestContext } from "@rito/module-kit";
import { and, asc, eq, inArray } from "drizzle-orm";
import type { z } from "zod";
import {
	deadlineHistory,
	deadlines,
	noticeStates,
} from "../../database/schema/index.ts";
import {
	changesBetween,
	type DeadlineRow,
	eventOf,
	moveTasks,
	publishChange,
} from "./deadline-changes.ts";
import type { Proposal } from "./notice-proposals.ts";
import { formatDate, nameOf } from "./text.ts";

type Notice = Omit<
	z.output<(typeof noticeChanged)["schema"]>,
	"change" | "reason"
>;
type Change = z.output<(typeof noticeChanged)["schema"]>["change"];

/** Caso achado pelo número do processo. `failed`: o módulo de casos não respondeu. */
export interface NoticeCase {
	caseId: string | null;
	failed: boolean;
}

const CHANGE_WARNING: Record<Change, string> = {
	rectified:
		"O tribunal alterou a publicação que originou este prazo. Confira.",
	cancelled:
		"O tribunal cancelou a publicação que originou este prazo. Confira.",
	reactivated:
		"O tribunal reativou a publicação que originou este prazo. Confira se o prazo recomeçou.",
};
/** Avisos que perdem o sentido com a mudança nova. Retificar não desfaz um cancelamento. */
const REPLACED: Record<Change, Change[]> = {
	rectified: ["rectified"],
	cancelled: ["cancelled", "reactivated"],
	reactivated: ["cancelled", "reactivated"],
};

export type NoticeState = typeof noticeStates.$inferSelect;

/** Segura a publicação até o fim da transação e devolve o que já se sabe dela. */
export async function lockNotice(
	ctx: RequestContext,
	{ tx }: UnitOfWork,
	noticeId: string,
): Promise<NoticeState> {
	await tx
		.insert(noticeStates)
		.values({ tenantId: ctx.tenantId, noticeId })
		.onConflictDoNothing();
	const [state] = await tx
		.select()
		.from(noticeStates)
		.where(eq(noticeStates.noticeId, noticeId))
		.for("update");
	if (!state) throw new Error("notice state missing");
	return state;
}

export async function updateNotice(
	{ tx }: UnitOfWork,
	state: NoticeState,
	set: Partial<Omit<NoticeState, "id" | "tenantId" | "noticeId">>,
): Promise<void> {
	await tx.update(noticeStates).set(set).where(eq(noticeStates.id, state.id));
}

/** Leva o sigilo para os prazos da publicação. Só fecha: evento atrasado não reabre o que era secreto. */
export async function markSecret(
	uow: UnitOfWork,
	state: NoticeState,
	fromCourt: boolean,
): Promise<boolean> {
	const secret = fromCourt || state.secret === true;
	if (secret !== state.secret) {
		await updateNotice(uow, state, { secret });
		await uow.tx
			.update(deadlines)
			.set({ secret })
			.where(eq(deadlines.noticeId, state.noticeId));
	}
	return secret;
}

export async function insertProposal(
	ctx: RequestContext,
	{ tx, publish, audit }: UnitOfWork,
	notice: Notice,
	input: { proposal: Proposal; caseId: string | null; secret: boolean },
): Promise<void> {
	const { proposal, caseId, secret } = input;
	const [row] = await tx
		.insert(deadlines)
		.values({
			...proposal,
			tenantId: ctx.tenantId,
			status: "proposed",
			computedDueOn: proposal.dueOn,
			caseId,
			cnjNumber: notice.cnjNumber,
			courtCode: notice.courtCode,
			noticeId: notice.noticeId,
			noticeAvailableOn: notice.availableOn,
			secret,
			republicationOf: notice.republicationOf,
			createdByKind: "system",
		})
		.returning();
	if (!row) throw new Error("deadline insert failed");
	await tx.insert(deadlineHistory).values({
		tenantId: ctx.tenantId,
		deadlineId: row.id,
		action: "proposed",
		actorKind: "system",
		changes: { dueOn: { from: null, to: row.dueOn } },
	});
	await publish(deadlineProposed, eventOf(row));
	await audit({
		action: "deadline.proposed",
		entityType: "deadline",
		entityId: row.id,
		summary: `Prazo proposto a partir de uma publicação: ${nameOf(row)}.`,
	});
}

/**
 * O tribunal mexeu em uma publicação já conhecida. Proposta em que ninguém tocou é refeita; o que uma
 * pessoa decidiu ou editou só ganha aviso. Nada some, nem no cancelamento.
 */
export async function applyNoticeChange(
	ctx: RequestContext,
	uow: UnitOfWork,
	notice: Notice,
	input: {
		change: Change;
		reason: string | null;
		changedAt: Date;
		proposals: readonly Proposal[];
		found: NoticeCase;
	},
): Promise<void> {
	const { change, changedAt, proposals, found } = input;
	const reason = input.reason?.trim().slice(0, 300) || null;
	const changeWarning = `${CHANGE_WARNING[change]}${reason ? ` Motivo informado pelo tribunal: ${reason}` : ""}`;
	const state = await lockNotice(ctx, uow, notice.noticeId);
	const secret = await markSecret(uow, state, notice.secret);

	// A fila pode entregar fora de ordem. A mudança mais nova já trouxe os dados finais.
	if (state.changedAt && state.changedAt > changedAt) return;
	await updateNotice(uow, state, {
		changedAt,
		proposedAt: state.proposedAt ?? changedAt,
	});
	const rows = await uow.tx
		.select()
		.from(deadlines)
		.where(eq(deadlines.noticeId, notice.noticeId))
		.orderBy(asc(deadlines.id))
		.for("update");
	const noticeCase = state.linkedByPerson
		? { caseId: state.linkedCaseId, failed: false }
		: found;

	const insert = (proposal: Proposal, extra: string[] = []) =>
		insertProposal(ctx, uow, notice, {
			proposal: {
				...proposal,
				warnings: [changeWarning, ...extra, ...proposal.warnings],
			},
			caseId: noticeCase.caseId,
			secret,
		});

	/** Mantém o aviso de cancelamento quando ele ainda vale. */
	const warningsFor = (row: DeadlineRow, base: readonly string[]) => [
		changeWarning,
		...base.filter(
			(text) =>
				!REPLACED[change].some((kind) => text.startsWith(CHANGE_WARNING[kind])),
		),
		...(base === row.warnings
			? []
			: row.warnings.filter(
					(text) =>
						change === "rectified" && text.startsWith(CHANGE_WARNING.cancelled),
				)),
	];

	async function update(
		row: DeadlineRow,
		set: Partial<typeof deadlines.$inferInsert> & { warnings: string[] },
	) {
		const [updated] = await uow.tx
			.update(deadlines)
			.set({
				...set,
				warnings: [...new Set(set.warnings)],
				version: row.version + 1,
			})
			.where(eq(deadlines.id, row.id))
			.returning();
		if (!updated) throw new Error("deadline update failed");
		await moveTasks(uow.tx, row, updated.caseId);
		await uow.tx.insert(deadlineHistory).values({
			tenantId: ctx.tenantId,
			deadlineId: row.id,
			action: `notice_${change}`,
			actorKind: "system",
			changes: changesBetween(row, updated),
			reason,
		});
		await uow.audit({
			action: `deadline.notice_${change}`,
			entityType: "deadline",
			entityId: row.id,
			summary: `${CHANGE_WARNING[change]} Prazo: ${nameOf(updated)}.`,
		});
		await publishChange(uow, row, updated);
	}
	const warn = (row: DeadlineRow) =>
		update(row, { warnings: warningsFor(row, row.warnings) });

	const pending = rows.filter(
		(row) => row.status === "proposed" || row.status === "open",
	);
	if (change === "cancelled") {
		for (const row of pending) await warn(row);
		// O cancelamento chegou antes da publicação: registra já, com o aviso.
		if (!state.proposedAt) {
			for (const proposal of proposals) await insert(proposal);
		}
		return;
	}

	const edited = await editedByPerson(uow, pending);
	const isUntouched = (row: DeadlineRow) =>
		row.status === "proposed" &&
		row.createdByKind === "system" &&
		!edited.has(row.id);
	const untouched = pending.filter(isUntouched);
	const kept = pending.filter((row) => !isUntouched(row));
	const closed = rows.filter((row) => !pending.includes(row));

	const { replaced, leftover, created } = match({
		proposals,
		untouched,
		decided: [
			...kept,
			// Dispensado talvez por causa do cancelamento, e a publicação voltou a valer: não conta.
			...closed.filter(
				(row) => change === "rectified" || row.status === "done",
			),
		],
		covers: (row, proposal) =>
			row.cnjNumber === notice.cnjNumber &&
			sameDate(row, proposal) &&
			// Encerrado não recebe aviso, então só vale se o trecho é o mesmo.
			(kept.includes(row) || row.excerpt === proposal.excerpt),
	});

	for (const [row, proposal] of replaced) {
		const warnings = warningsFor(row, proposal.warnings);
		if (row.dueOn !== proposal.dueOn) {
			warnings.unshift(
				`O vencimento mudou de ${formatDate(row.dueOn)} para ${formatDate(proposal.dueOn)} porque o tribunal alterou a publicação.`,
			);
		}
		await update(row, {
			...proposal,
			warnings,
			computedDueOn: row.computedDueOn ?? proposal.dueOn,
			cnjNumber: notice.cnjNumber,
			courtCode: notice.courtCode,
			noticeAvailableOn: notice.availableOn,
			republicationOf: notice.republicationOf,
			caseId: nextCase(row, notice, noticeCase),
		});
	}
	for (const row of leftover) {
		await update(row, {
			warnings: [
				"O texto novo da publicação não traz mais este prazo. Confira e dispense se for o caso.",
				...warningsFor(row, row.warnings),
			],
		});
	}
	for (const row of kept) await warn(row);

	const decided = [...new Set([...kept, ...closed].map((row) => row.dueOn))];
	for (const proposal of created) {
		await insert(
			proposal,
			decided.length > 0
				? [
						`Esta publicação já tinha prazo conferido por uma pessoa, com vencimento em ${decided.map(formatDate).join(" e ")}. Ele não foi alterado; veja qual vale.`,
					]
				: [],
		);
	}
}

async function editedByPerson(
	{ tx }: UnitOfWork,
	rows: readonly DeadlineRow[],
): Promise<Set<string>> {
	if (rows.length === 0) return new Set();
	const found = await tx
		.selectDistinct({ id: deadlineHistory.deadlineId })
		.from(deadlineHistory)
		.where(
			and(
				inArray(
					deadlineHistory.deadlineId,
					rows.map((row) => row.id),
				),
				eq(deadlineHistory.action, "edited"),
			),
		);
	return new Set(found.map((entry) => entry.id));
}

/** A pessoa pode ter escolhido outra data sabendo da calculada; nenhuma das duas é novidade. */
function sameDate(row: DeadlineRow, proposal: { dueOn: CivilDate }): boolean {
	return (
		proposal.dueOn === row.dueOn ||
		proposal.dueOn === row.calculation?.result.dueOn
	);
}

function nextCase(
	row: DeadlineRow,
	notice: Notice,
	found: NoticeCase,
): string | null {
	if (row.caseSetByPerson || found.failed) return row.caseId;
	return row.cnjNumber === notice.cnjNumber
		? (found.caseId ?? row.caseId)
		: found.caseId;
}

/** Casa cada prazo do texto novo com no máximo um prazo que já existe, do mais parecido ao menos. */
function match(input: {
	proposals: readonly Proposal[];
	untouched: readonly DeadlineRow[];
	decided: readonly DeadlineRow[];
	covers(row: DeadlineRow, proposal: Proposal): boolean;
}) {
	const created = [...input.proposals];
	const leftover = [...input.untouched];
	const replaced: [DeadlineRow, Proposal][] = [];
	const pair = (same: (row: DeadlineRow, proposal: Proposal) => boolean) => {
		for (const row of [...leftover]) {
			const index = created.findIndex((proposal) => same(row, proposal));
			const [proposal] = index < 0 ? [] : created.splice(index, 1);
			if (!proposal) continue;
			replaced.push([row, proposal]);
			leftover.splice(leftover.indexOf(row), 1);
		}
	};
	pair((row, next) => row.title === next.title && row.dueOn === next.dueOn);
	for (const row of input.decided) {
		const candidates = created.filter((next) => input.covers(row, next));
		const covered =
			candidates.find((next) => next.title === row.title) ?? candidates[0];
		if (covered) created.splice(created.indexOf(covered), 1);
	}
	pair((row, next) => row.title === next.title);
	pair(() => true);
	return { replaced, leftover, created };
}
