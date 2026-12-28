import type { CivilDate } from "@rito/module-kit";
import type { DeadlineRecord } from "../../repositories/deadline-repository.ts";
import type { Proposal } from "./notice-reading/notice-proposals.ts";
import type { Notice, NoticeCase } from "./notice-rules.ts";

/** A pessoa pode ter escolhido outra data sabendo da calculada; nenhuma das duas é novidade. */
export function sameDate(
	row: DeadlineRecord,
	proposal: { dueOn: CivilDate },
): boolean {
	return (
		proposal.dueOn === row.dueOn ||
		proposal.dueOn === row.calculation?.result.dueOn
	);
}

export function nextCase(
	row: DeadlineRecord,
	notice: Pick<Notice, "cnjNumber">,
	found: Pick<NoticeCase, "caseId" | "failed">,
): string | null {
	if (row.caseSetByPerson || found.failed) return row.caseId;
	return row.cnjNumber === notice.cnjNumber
		? (found.caseId ?? row.caseId)
		: found.caseId;
}

/** Casa cada prazo do texto novo com no máximo um prazo que já existe, do mais parecido ao menos. */
export function matchProposals(input: {
	proposals: readonly Proposal[];
	untouched: readonly DeadlineRecord[];
	decided: readonly DeadlineRecord[];
	covers(row: DeadlineRecord, proposal: Proposal): boolean;
}) {
	const created = [...input.proposals];
	const leftover = [...input.untouched];
	const replaced: [DeadlineRecord, Proposal][] = [];
	const pair = (same: (row: DeadlineRecord, proposal: Proposal) => boolean) => {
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
