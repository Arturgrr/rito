import { expect, test } from "vitest";
import { groupDeadlines, groupRelated } from "./-grouping.ts";

const deadline = (
	dueOn: string,
	status: "proposed" | "open" | "done" | "dismissed" = "open",
) => ({ dueOn, status });

test("separa por data: vencidos, hoje, próximos 7 dias e depois", () => {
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
	const dates = (items: { dueOn: string }[]) => items.map((i) => i.dueOn);
	expect(dates(groups.overdue)).toEqual(["2027-01-03"]);
	expect(dates(groups.today)).toEqual(["2027-01-04"]);
	expect(dates(groups.week)).toEqual(["2027-01-05", "2027-01-11"]);
	expect(dates(groups.later)).toEqual(["2027-01-12"]);
});

test("o que falta confirmar fica à parte, mesmo vencido, do mais antigo ao mais novo", () => {
	const groups = groupDeadlines(
		[deadline("2027-02-01", "proposed"), deadline("2026-12-01", "proposed")],
		"2027-01-04",
	);
	expect(groups.toConfirm.map(({ dueOn }) => dueOn)).toEqual([
		"2026-12-01",
		"2027-02-01",
	]);
	expect(groups.overdue).toEqual([]);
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
