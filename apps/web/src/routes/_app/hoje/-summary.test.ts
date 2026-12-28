import { expect, test } from "vitest";
import type { Deadline } from "../prazos/-queries.ts";
import type { NoticeItem } from "../publicacoes/-queries.ts";
import {
	type Board,
	describeNothing,
	laterProposals,
	splitByDeadline,
} from "./-summary.ts";

const deadline = (id: string): Deadline => ({
	id,
	title: "Contestação",
	dueOn: "2027-01-04",
	overdue: false,
	officialCalendar: null,
	basis: "typed",
	alternative: null,
	excerpt: null,
	createdByUserId: null,
	confirmedAt: null,
	computedDueOn: null,
	status: "proposed",
	caseId: null,
	caseTitle: null,
	noticeId: null,
	warnings: [],
	notes: null,
	closedAt: null,
	closingNote: null,
	createdByKind: "system",
	createdAt: "2027-01-01T12:00:00Z",
	version: 1,
});
const section = (ids: string[], total = ids.length) => ({
	items: ids.map(deadline),
	total,
});
const board = (changes: Partial<Board>): Board => ({
	today: "2027-01-04",
	overdue: section([]),
	dueToday: section([]),
	nextSevenDays: section([]),
	toConfirm: section([]),
	...changes,
});

test("sugestão que já apareceu por data não se repete", () => {
	const later = laterProposals(
		board({
			overdue: section(["a"]),
			nextSevenDays: section(["b", "confirmado"]),
			toConfirm: section(["a", "b", "c"]),
		}),
	);
	expect(later.items.map(({ id }) => id)).toEqual(["c"]);
	expect(later.total).toBe(1);
});

test("o total inclui sugestões que não vieram na primeira página", () => {
	expect(
		laterProposals(
			board({ overdue: section(["a"]), toConfirm: section(["a", "b"], 150) }),
		).total,
	).toBe(149);
});

test("junta o que está vazio em uma frase", () => {
	expect(describeNothing([])).toBeNull();
	expect(describeNothing(["nenhum prazo vencido"])).toBe(
		"Nenhum prazo vencido.",
	);
	expect(
		describeNothing([
			"nenhum prazo vencido",
			"nenhum prazo para hoje",
			"nenhum compromisso hoje nem amanhã",
		]),
	).toBe(
		"Nenhum prazo vencido, nenhum prazo para hoje e nenhum compromisso hoje nem amanhã.",
	);
});

test("publicação sem prazo nenhum não some no meio das outras", () => {
	const notice = (id: string): NoticeItem => ({
		id,
		origin: "djen",
		status: "active",
		courtCode: "TJMG",
		cnjNumber: null,
		proceedingId: null,
		caseId: null,
		caseTitle: null,
		availableOn: "2027-01-04",
		publishedOn: "2027-01-05",
		kind: "Intimação",
		court: null,
		secret: false,
		ownershipDoubtful: false,
		republicationOf: null,
		handled: false,
		excerpt: "Texto.",
	});
	const { without, others } = splitByDeadline(
		[notice("a"), notice("b"), notice("c")],
		["b", "de-outra-publicacao"],
	);
	expect(without.map(({ id }) => id)).toEqual(["a", "c"]);
	expect(others.map(({ id }) => id)).toEqual(["b"]);
});
