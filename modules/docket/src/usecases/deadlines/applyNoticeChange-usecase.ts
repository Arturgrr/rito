import type { CasesApi, noticeChanged } from "@rito/contracts";
import type { ModuleDb, UnitOfWork } from "@rito/db";
import type {
	EventEnvelope,
	JobQueue,
	Logger,
	RequestContext,
} from "@rito/module-kit";
import type { z } from "zod";
import { DeadlineHistoryRepository } from "../../repositories/deadline-history-repository.ts";
import {
	type DeadlineRecord,
	DeadlineRepository,
	type NewDeadlineRecord,
} from "../../repositories/deadline-repository.ts";
import { NoticeStateRepository } from "../../repositories/notice-state-repository.ts";
import {
	changesBetween,
	moveTasks,
	publishChange,
} from "./deadline-changes.ts";
import type { DismissHandledDeadlinesUseCase } from "./dismissHandledDeadlines-usecase.ts";
import { matchProposals, nextCase, sameDate } from "./notice-matching.ts";
import {
	type Proposal,
	readProposals,
} from "./notice-reading/notice-proposals.ts";
import {
	findNoticeCase,
	insertProposal,
	markSecret,
	type Notice,
	type NoticeCase,
	recheckNotice,
	termContextOf,
} from "./notice-rules.ts";
import type { SyncDeadlineCasesUseCase } from "./syncDeadlineCases-usecase.ts";
import { formatDate, nameOf } from "./text.ts";

type ChangedNotice = z.output<(typeof noticeChanged)["schema"]>;
type Change = ChangedNotice["change"];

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

interface Deps {
	db: ModuleDb;
	cases: CasesApi;
	logger: Logger;
	jobs: JobQueue;
	syncDeadlineCases: SyncDeadlineCasesUseCase;
	dismissHandledDeadlines: DismissHandledDeadlinesUseCase;
}

/**
 * O tribunal mexeu em uma publicação já conhecida. Proposta em que ninguém tocou é refeita; o que uma
 * pessoa decidiu ou editou só ganha aviso. Nada some, nem no cancelamento.
 */
export class ApplyNoticeChangeUseCase {
	readonly #deps: Deps;

	constructor(deps: Deps) {
		this.#deps = deps;
	}

	async execute(
		ctx: RequestContext,
		event: EventEnvelope<ChangedNotice>,
	): Promise<void> {
		const { change, reason, ...notice } = event.payload;
		const found = await findNoticeCase(this.#deps, ctx, notice);
		const proposals = readProposals(notice);
		await this.#deps.db.runOnce(
			ctx,
			event,
			"apply-notice-change",
			async (uow) =>
				applyChange(ctx, uow, notice, {
					change,
					reason,
					changedAt: new Date(event.occurredAt),
					proposals: proposals(await termContextOf(uow.tx, notice, found)),
					found,
				}),
		);
		await this.#deps.dismissHandledDeadlines.execute(ctx, notice.noticeId);
		await recheckNotice(this.#deps, ctx, notice.noticeId, found);
	}
}

async function applyChange(
	ctx: RequestContext,
	uow: UnitOfWork,
	notice: Notice,
	input: {
		change: Change;
		reason: string | null;
		changedAt: Date;
		proposals: readonly Proposal[];
		found: Pick<NoticeCase, "caseId" | "failed">;
	},
): Promise<void> {
	const { change, changedAt, proposals, found } = input;
	const reason = input.reason?.trim().slice(0, 300) || null;
	const changeWarning = `${CHANGE_WARNING[change]}${reason ? ` Motivo informado pelo tribunal: ${reason}` : ""}`;
	const { tx } = uow;
	const deadlines = new DeadlineRepository(tx);
	const history = new DeadlineHistoryRepository(tx);
	const notices = new NoticeStateRepository(tx);
	const state = await notices.lock({
		tenantId: ctx.tenantId,
		noticeId: notice.noticeId,
	});
	const secret = await markSecret(tx, state, notice.secret);

	// A fila pode entregar fora de ordem. A mudança mais nova já trouxe os dados finais.
	if (state.changedAt && state.changedAt > changedAt) return;
	await notices.update(state.id, {
		changedAt,
		proposedAt: state.proposedAt ?? changedAt,
	});
	const rows = await deadlines.lockByNotice(notice.noticeId);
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
	const warningsFor = (row: DeadlineRecord, base: readonly string[]) => [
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
		row: DeadlineRecord,
		set: Partial<NewDeadlineRecord> & { warnings: string[] },
	) {
		const updated = await deadlines.update(row.id, {
			...set,
			warnings: [...new Set(set.warnings)],
			version: row.version + 1,
		});
		await moveTasks(uow, row, updated.caseId);
		await history.add({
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
	const warn = (row: DeadlineRecord) =>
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

	const edited = await history.findEdited(pending.map((row) => row.id));
	const isUntouched = (row: DeadlineRecord) =>
		row.status === "proposed" &&
		row.createdByKind === "system" &&
		!edited.has(row.id);
	const untouched = pending.filter(isUntouched);
	const kept = pending.filter((row) => !isUntouched(row));
	const closed = rows.filter((row) => !pending.includes(row));

	const { replaced, leftover, created } = matchProposals({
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
