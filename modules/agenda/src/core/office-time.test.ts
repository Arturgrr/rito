import { expect, test } from "vitest";
import {
	officeDate,
	officeInstant,
	officeIso,
	periodBetween,
} from "./office-time.ts";

test("o dia começa e termina à meia-noite de São Paulo", () => {
	expect(officeInstant("2026-03-31").toISOString()).toBe(
		"2026-03-31T03:00:00.000Z",
	);
	expect(officeDate(new Date("2026-04-01T02:59:59Z"))).toBe("2026-03-31");
	expect(officeDate(new Date("2026-04-01T03:00:00Z"))).toBe("2026-04-01");
	expect(officeIso(new Date("2027-01-01T01:30:00Z"))).toBe(
		"2026-12-31T22:30:00-03:00",
	);
});

test("aguenta horário de verão, como o que existiu até 2019", () => {
	// Em 04/11/2018 o relógio pulou de 00:00 para 01:00.
	expect(officeIso(officeInstant("2018-11-04"))).toBe(
		"2018-11-04T01:00:00-02:00",
	);
	// Em 18/02/2018 o relógio voltou de 00:00 para 23:00 do dia 17.
	expect(officeIso(officeInstant("2018-02-18"))).toBe(
		"2018-02-18T00:00:00-03:00",
	);
	expect(officeIso(officeInstant("2018-12-10", "14:00"))).toBe(
		"2018-12-10T14:00:00-02:00",
	);
});

test("período por dia inclui o último dia; por instante, o fim é exclusivo", () => {
	const days = periodBetween({ from: "2026-02-28", to: "2026-02-28" });
	expect(days.endsAt.toISOString()).toBe("2026-03-01T03:00:00.000Z");
	const instants = periodBetween({
		from: "2026-03-10T14:00:00-03:00",
		to: "2026-03-10T18:00:00Z",
	});
	expect(instants.endsAt.getTime() - instants.startsAt.getTime()).toBe(
		3_600_000,
	);
	expect(() => periodBetween({ from: "2026-03-02", to: "2026-03-01" })).toThrow(
		/depois do início/,
	);
	expect(() => periodBetween({ from: "ontem", to: "2026-03-01" })).toThrow(
		/depois do início/,
	);
});
