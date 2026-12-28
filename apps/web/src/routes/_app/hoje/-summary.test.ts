import { describe, expect, test } from "vitest";
import type { Deadline } from "../prazos/-queries.ts";
import type { NoticeItem } from "../publicacoes/-queries.ts";
import {
	type Board,
	describeNothing,
	emptyDeadlineLists,
	laterProposals,
	splitNotices,
} from "./-summary.ts";

const deadline = (id: string, changes: Partial<Deadline> = {}): Deadline => ({
	id,
	title: "Contestação",
	dueOn: "2027-01-04",
	earliestOn: "2027-01-04",
	needsReading: false,
	cnjNumber: null,
	courtCode: null,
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
	...changes,
});
const section = (ids: string[], total = ids.length) => ({
	items: ids.map((id) => deadline(id)),
	total,
});
const board = (changes: Partial<Board>): Board => ({
	today: "2027-01-04",
	overdue: section([]),
	dueToday: section([]),
	nextSevenDays: section([]),
	toConfirm: section([]),
	readings: section([]),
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

test("com publicação por ler, a tela não diz que não há prazo", () => {
	expect(emptyDeadlineLists(board({}), 0)).toHaveLength(3);
	expect(emptyDeadlineLists(board({}), 1)).toEqual([]);
	expect(emptyDeadlineLists(board({ readings: section(["a"]) }), 0)).toEqual(
		[],
	);
	expect(emptyDeadlineLists(board({ dueToday: section(["a"]) }), 0)).toEqual([
		"nenhum prazo vencido",
		"nenhum prazo nos próximos 7 dias",
	]);
});

describe("cada publicação aparece em um lugar só", () => {
	const notice = (id: string, availableOn = "2027-01-04"): NoticeItem => ({
		id,
		origin: "djen",
		status: "active",
		courtCode: "TJMG",
		cnjNumber: null,
		proceedingId: null,
		caseId: null,
		caseTitle: null,
		availableOn,
		publishedOn: "2027-01-05",
		kind: "Intimação",
		court: null,
		secret: false,
		ownershipDoubtful: false,
		republicationOf: null,
		handled: false,
		excerpt: "Texto.",
	});
	const reading = (id: string, noticeId: string, title: string) =>
		deadline(id, { noticeId, title, needsReading: true });

	test("sem prazo nenhum ou por ler vai para a leitura, as mais novas primeiro", () => {
		const { toRead, decided, loose } = splitNotices(
			[
				notice("sem-prazo", "2026-10-01"),
				notice("por-ler", "2026-12-01"),
				notice("com-prazo"),
			],
			[
				reading("1", "por-ler", "Analisar publicação (Intimação)"),
				deadline("2", { noticeId: "com-prazo" }),
			],
		);
		expect(toRead.map(({ notice: { id } }) => id)).toEqual([
			"por-ler",
			"sem-prazo",
		]);
		expect(decided.map(({ id }) => id)).toEqual(["com-prazo"]);
		expect(loose).toEqual([]);
	});

	test("sinal de prazo que o Rito não calculou aparece pelo nome", () => {
		const { toRead } = splitNotices(
			[notice("a")],
			[
				reading("1", "a", "Analisar publicação (Intimação)"),
				reading("2", "a", "Conferir prazo: Contestação"),
			],
		);
		expect(toRead[0]?.possible).toEqual(["Contestação"]);
	});

	test("lembrete de publicação já tratada não some", () => {
		const { loose } = splitNotices(
			[],
			[reading("1", "tratada", "Conferir prazo: Recurso"), deadline("2")],
		);
		expect(loose.map(({ id }) => id)).toEqual(["1"]);
	});
});
