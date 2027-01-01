import { afterEach, expect, test, vi } from "vitest";
import {
	byDay,
	describeWhen,
	officeInstant,
	overlaps,
	periodOf,
	shift,
	timeOnDay,
} from "./-time.ts";

const item = (
	startsOn: string,
	start: string,
	endsOn: string,
	end: string,
) => ({
	allDay: false,
	startsAt: officeInstant(startsOn, start),
	endsAt: officeInstant(endsOn, end),
	startsOn,
	endsOn,
});

afterEach(() => {
	vi.unstubAllEnvs();
});

test.each(["America/Sao_Paulo", "Asia/Tokyo", "America/Manaus"])(
	"a hora é a de São Paulo com o aparelho em %s",
	(zone) => {
		vi.stubEnv("TZ", zone);
		expect(new Intl.DateTimeFormat().resolvedOptions().timeZone).toBe(zone);
		expect(officeInstant("2027-01-04", "14:00")).toBe(
			"2027-01-04T17:00:00.000Z",
		);
		expect(officeInstant("2027-01-04", "23:30")).toBe(
			"2027-01-05T02:30:00.000Z",
		);
		expect(
			describeWhen(item("2027-01-04", "22:00", "2027-01-04", "23:30")),
		).toBe("segunda, 04/01/2027, das 22:00 às 23:30");
	},
);

test("respeita o horário de verão de quando ele existia", () => {
	expect(officeInstant("2018-12-10", "14:00")).toBe("2018-12-10T16:00:00.000Z");
	// 4 de novembro de 2018: à meia-noite o relógio foi para 01:00.
	expect(officeInstant("2018-11-04", "01:00")).toBe("2018-11-04T03:00:00.000Z");
	expect(officeInstant("2018-11-03", "23:00")).toBe("2018-11-04T02:00:00.000Z");
});

test("semana de domingo a sábado, inclusive na virada do ano", () => {
	expect(periodOf("semana", "2026-12-30")).toEqual({
		from: "2026-12-27",
		to: "2027-01-02",
	});
	expect(periodOf("semana", "2026-12-27").from).toBe("2026-12-27");
	expect(periodOf("semana", "2027-01-02").from).toBe("2026-12-27");
});

test("mês mostra semanas inteiras", () => {
	expect(periodOf("mes", "2027-01-15")).toEqual({
		from: "2026-12-27",
		to: "2027-02-06",
	});
	// Fevereiro de 2026 cabe certinho em quatro semanas.
	expect(periodOf("mes", "2026-02-10")).toEqual({
		from: "2026-02-01",
		to: "2026-02-28",
	});
});

test("avançar e voltar", () => {
	expect(shift("mes", "2027-01-31", 1)).toBe("2027-02-28");
	expect(shift("semana", "2026-12-30", 1)).toBe("2027-01-06");
	const next = shift("lista", "2026-12-27", 1);
	expect(periodOf("lista", "2026-12-27").to < next).toBe(true);
	expect(shift("lista", next, -1)).toBe("2026-12-27");
});

test("compromisso de vários dias aparece em cada um", () => {
	const trip = item("2026-12-26", "18:00", "2026-12-28", "09:00");
	const days = byDay([trip], "2026-12-27", "2026-12-29");
	expect([...days].map(([day, list]) => [day, list.length])).toEqual([
		["2026-12-27", 1],
		["2026-12-28", 1],
		["2026-12-29", 0],
	]);
	expect(timeOnDay(trip, "2026-12-26")).toBe("A partir de 18:00");
	expect(timeOnDay(trip, "2026-12-27")).toBe("Dia inteiro");
	expect(timeOnDay(trip, "2026-12-28")).toBe("Até 09:00");
});

test("no dia, o que é do dia inteiro vem primeiro e o resto pela hora", () => {
	const late = item("2026-12-28", "15:00", "2026-12-28", "16:00");
	const early = item("2026-12-28", "09:00", "2026-12-28", "10:00");
	const whole = {
		...item("2026-12-28", "00:00", "2026-12-28", "23:59"),
		allDay: true,
	};
	expect(
		byDay([late, early, whole], "2026-12-28", "2026-12-28").get("2026-12-28"),
	).toEqual([whole, early, late]);
});

test("um atrás do outro não é choque", () => {
	const first = item("2026-12-28", "14:00", "2026-12-28", "15:00");
	const next = item("2026-12-28", "15:00", "2026-12-28", "16:00");
	const during = item("2026-12-28", "14:30", "2026-12-28", "14:45");
	expect(overlaps(first, next)).toBe(false);
	expect(overlaps(first, during)).toBe(true);
	expect(overlaps(during, first)).toBe(true);
});
