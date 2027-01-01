import { expect, test } from "vitest";
import { type Facts, guideProgress, STEPS } from "./-progress.ts";

const nothing: Facts = {
	marked: [],
	oabs: 0,
	pushOn: false,
	cases: 0,
	agreements: 0,
	agents: 0,
};

test("conta nova: só a proteção da conta está pronta, e o próximo é a OAB", () => {
	expect(guideProgress(nothing)).toMatchObject({ count: 1, next: "oab" });
});

test("aviso conta como pronto pelo aparelho ou porque a pessoa marcou", () => {
	expect(guideProgress({ ...nothing, pushOn: true }).done.alerts).toBe(true);
	expect(guideProgress({ ...nothing, marked: ["alerts"] }).done.alerts).toBe(
		true,
	);
});

test("o que não deu para consultar nunca aparece como pronto", () => {
	const { done, next } = guideProgress({ ...nothing, oabs: undefined });
	expect(done.oab).toBeUndefined();
	expect(next).toBe("oab");
});

test("com tudo feito, não sobra próximo passo", () => {
	expect(
		guideProgress({
			marked: ["first_check", "deadline_rules", "alerts"],
			oabs: 1,
			pushOn: false,
			cases: 3,
			agreements: 1,
			agents: 1,
		}),
	).toMatchObject({ count: STEPS.length, next: undefined });
});
