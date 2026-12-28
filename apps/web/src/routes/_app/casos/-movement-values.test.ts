import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
	type MovementValues,
	movementBody,
	movementSchema,
} from "./-movement-values.ts";

beforeEach(() => {
	vi.useFakeTimers({ now: new Date("2027-01-05T01:00:00Z") });
});
afterEach(() => {
	vi.useRealTimers();
});

const base: MovementValues = {
	proceedingId: "1",
	date: "2027-01-04",
	time: "",
	title: "Juntada",
	detail: "",
};
const problems = (change: Partial<MovementValues>) =>
	movementSchema
		.safeParse({ ...base, ...change })
		.error?.issues.map(({ path }) => path[0]) ?? [];

test("andamento vale no dia de São Paulo, com ou sem hora", () => {
	expect(movementBody(base).occurredAt).toBe("2027-01-04T03:00:00.000Z");
	expect(movementBody({ ...base, time: "14h30" }).occurredAt).toBe(
		"2027-01-04T17:30:00.000Z",
	);
});

test("recusa dia futuro, hora errada e processo sem escolher", () => {
	expect(problems({})).toEqual([]);
	expect(problems({ date: "2027-01-05" })).toEqual(["date"]);
	expect(problems({ time: "25:00" })).toEqual(["time"]);
	expect(problems({ proceedingId: null })).toEqual(["proceedingId"]);
});
