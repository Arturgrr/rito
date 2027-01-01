import { expect, test } from "vitest";
import type { Deadline } from "../prazos/-queries.ts";
import {
	checkBeforeHandling,
	DEFAULT_CHOICE,
	pickUnconfirmed,
	toDismiss,
} from "./-handling.ts";

const deadline = (changes: Partial<Deadline>): Deadline => ({
	id: "a",
	title: "Contestação",
	dueOn: "2027-01-04",
	earliestOn: "2027-01-04",
	needsReading: false,
	cnjNumber: null,
	courtCode: null,
	overdue: false,
	officialCalendar: null,
	basis: "calculated",
	alternative: null,
	excerpt: null,
	createdByUserId: null,
	confirmedAt: null,
	computedDueOn: null,
	status: "proposed",
	caseId: null,
	caseTitle: null,
	noticeId: "n",
	warnings: [],
	notes: null,
	closedAt: null,
	closingNote: null,
	createdByKind: "system",
	createdAt: "2027-01-01T12:00:00Z",
	version: 1,
	...changes,
});
const reading = deadline({ needsReading: true, basis: "provisional" });

test("sem prazo criado, pergunta antes de marcar como tratada", () => {
	expect(checkBeforeHandling([])?.title).toBe(
		"Nenhum prazo foi criado a partir desta publicação",
	);
	expect(checkBeforeHandling([reading])).toBeNull();
});

test("falha ao ler os prazos não passa por publicação sem pendência", () => {
	expect(checkBeforeHandling(undefined)?.title).toContain("Não deu");
});

test("só o que ninguém confirmou pode sair junto", () => {
	const suggestion = deadline({});
	expect(
		pickUnconfirmed([
			reading,
			suggestion,
			deadline({ status: "open" }),
			deadline({ status: "dismissed", needsReading: true }),
		]),
	).toEqual({ readings: [reading], suggestions: [suggestion] });
});

test("sugestão com data só é dispensada se a pessoa marcar", () => {
	const both = pickUnconfirmed([reading, deadline({})]);
	expect(toDismiss(DEFAULT_CHOICE, both)).toBe("readings");
	expect(toDismiss({ readings: false, suggestions: false }, both)).toBe(
		"nothing",
	);
	expect(toDismiss({ readings: true, suggestions: true }, both)).toBe(
		"suggestions",
	);
});

test("o prazo que ainda pode estar correndo vem antes dos antigos", () => {
	const { suggestions } = pickUnconfirmed([
		deadline({ id: "antigo", earliestOn: "2026-10-01" }),
		deadline({ id: "novo", earliestOn: "2027-01-04" }),
	]);
	expect(suggestions.map(({ id }) => id)).toEqual(["novo", "antigo"]);
});

test("o que a tela não mostrou não é dispensado", () => {
	expect(
		toDismiss({ readings: true, suggestions: true }, pickUnconfirmed([])),
	).toBe("nothing");
});
