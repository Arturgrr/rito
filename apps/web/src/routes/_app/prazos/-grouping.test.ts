import { expect, test } from "vitest";
import { groupDeadlines, groupRelated } from "./-grouping.ts";

const deadline = (
	earliestOn: string,
	status: "proposed" | "open" | "done" | "dismissed" = "open",
	needsReading = false,
) => ({ earliestOn, status, needsReading });
const dates = (items: { earliestOn: string }[]) =>
	items.map((item) => item.earliestOn);

test("separa pela data mais cedo: vencidos, hoje, próximos 7 dias e depois", () => {
	const groups = groupDeadlines(
		[
			deadline("2027-01-12"),
			deadline("2027-01-11"),
			deadline("2027-01-05"),
			deadline("2027-01-04"),
			deadline("2027-01-03"),
		],
		"2027-01-04",
	);
	expect(dates(groups.overdue)).toEqual(["2027-01-03"]);
	expect(dates(groups.today)).toEqual(["2027-01-04"]);
	expect(dates(groups.week)).toEqual(["2027-01-05", "2027-01-11"]);
	expect(dates(groups.later)).toEqual(["2027-01-12"]);
});

test("sugestão que pode vencer hoje aparece em hoje; só as distantes ficam à parte", () => {
	const groups = groupDeadlines(
		[deadline("2027-02-01", "proposed"), deadline("2027-01-04", "proposed")],
		"2027-01-04",
	);
	expect(dates(groups.today)).toEqual(["2027-01-04"]);
	expect(dates(groups.toConfirm)).toEqual(["2027-02-01"]);
});

test("nos vencidos, os confirmados vêm antes, e depois as sugestões mais recentes", () => {
	const groups = groupDeadlines(
		[
			deadline("2026-10-01", "proposed"),
			deadline("2027-01-02", "proposed"),
			deadline("2027-01-01"),
		],
		"2027-01-04",
	);
	expect(dates(groups.overdue)).toEqual([
		"2027-01-01",
		"2027-01-02",
		"2026-10-01",
	]);
});

test("publicação para ler nunca aparece como prazo vencido", () => {
	const groups = groupDeadlines(
		[
			deadline("2026-10-01", "proposed", true),
			deadline("2026-12-01", "proposed", true),
		],
		"2027-01-04",
	);
	expect(groups.overdue).toEqual([]);
	expect(dates(groups.readings)).toEqual(["2026-12-01", "2026-10-01"]);
});

test("cumprido e dispensado não entram", () => {
	const groups = groupDeadlines(
		[deadline("2027-01-04", "done"), deadline("2027-01-04", "dismissed")],
		"2027-01-04",
	);
	expect(Object.values(groups).flat()).toEqual([]);
});

test("prazo da mesma publicação não é anunciado como republicação", () => {
	const item = (relation: "same_notice" | "republication") => ({
		relation,
		id: relation,
		title: "Recurso",
		status: "proposed" as const,
		dueOn: "2027-01-27",
		earliestOn: "2027-01-27",
	});
	const [same, ...rest] = groupRelated([item("same_notice")]);
	expect(rest).toEqual([]);
	expect(same).toMatchObject({
		title: "Outros prazos da mesma publicação",
		description: undefined,
	});
	expect(groupRelated([item("republication")])[0]?.description).toContain(
		"publicada mais de uma vez",
	);
});
