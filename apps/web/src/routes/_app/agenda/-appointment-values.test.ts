import { expect, test } from "vitest";
import {
	appointmentSchema,
	endFollowing,
	lastDateFollowing,
	newValues,
	videoLink,
	whenBody,
} from "./-appointment-values.ts";

const base = {
	...newValues({ date: "2027-01-04" }),
	title: "Audiência",
	start: "14:00",
	end: "15:00",
};
const problems = (
	mode: "create" | "edit" | "reschedule",
	change: Partial<typeof base>,
) =>
	appointmentSchema(mode)
		.safeParse({ ...base, ...change })
		.error?.issues.map(({ path }) => path[0]) ?? [];

test("horário vira instante de São Paulo, mesmo digitado de qualquer jeito", () => {
	expect(whenBody({ ...base, start: "14h", end: "1530" })).toEqual({
		allDay: false,
		startsAt: "2027-01-04T17:00:00.000Z",
		endsAt: "2027-01-04T18:30:00.000Z",
	});
	expect(whenBody({ ...base, allDay: true, lastDate: "2027-01-06" })).toEqual({
		allDay: true,
		startsOn: "2027-01-04",
		endsOn: "2027-01-06",
	});
	expect(whenBody({ ...base, end: "13:00" })).toBeNull();
	expect(whenBody({ ...base, date: "31/02/2027" })).toBeNull();
});

test("só reclama do que a tela está mostrando", () => {
	expect(problems("create", {})).toEqual([]);
	expect(problems("create", { end: "14:00" })).toEqual(["end"]);
	expect(problems("create", { end: "01:00", lastDate: "2027-01-05" })).toEqual(
		[],
	);
	expect(problems("create", { lastDate: "2027-01-03" })).toEqual(["lastDate"]);
	expect(problems("create", { allDay: true, start: "", end: "" })).toEqual([]);
	expect(problems("edit", { start: "", title: "" })).toEqual(["title"]);
	expect(problems("reschedule", { title: "", start: "" })).toEqual(["start"]);
});

test("link de vídeo só com https", () => {
	expect(videoLink("meet.google.com/abc-defg")).toBe(
		"https://meet.google.com/abc-defg",
	);
	expect(videoLink("http://exemplo.com")).toBeNull();
	expect(videoLink("javascript:alert(1)")).toBeNull();
	expect(videoLink("sala 3")).toBeNull();
});

test("hora que não existe é recusada", () => {
	expect(problems("create", { end: "25:00" })).toEqual(["end"]);
	expect(whenBody({ ...base, end: "25:00" })).toBeNull();
});

test("ano trocado é avisado no campo do dia, antes de a API recusar", () => {
	expect(problems("create", { date: "2207-01-04" })).toEqual(["date"]);
	expect(problems("reschedule", { date: "0207-01-04" })).toEqual(["date"]);
	expect(whenBody({ ...base, date: "2207-01-04" })).toBeNull();
	expect(problems("create", { allDay: true, lastDate: "2028-06-01" })).toEqual([
		"lastDate",
	]);
});

test("o fim acompanha o começo e mantém a duração", () => {
	expect(endFollowing("", "14:30", "")).toBe("15:30");
	expect(endFollowing("14:00", "16h", "15:30")).toBe("17:30");
	expect(endFollowing("14:00", "9", "14:45")).toBe("09:45");
	// Passaria da meia-noite: quem decide é a pessoa.
	expect(endFollowing("14:00", "23:30", "15:00")).toBe("");
	// Fim digitado antes do começo não é trocado.
	expect(endFollowing("", "14:00", "18:00")).toBe("18:00");
	expect(endFollowing("14:00", "", "15:00")).toBe("15:00");
});

test("mudar o primeiro dia leva o último junto", () => {
	expect(lastDateFollowing("2027-01-04", "2027-01-30", "2027-01-06")).toBe(
		"2027-02-01",
	);
	expect(lastDateFollowing("2027-01-04", "2027-01-05", "")).toBe("");
});
