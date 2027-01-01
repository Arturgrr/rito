import { expect, test } from "vitest";
import { describeDates, describeOrigin, mayBeRealDeadline } from "./-dates.ts";

const today = "2026-12-28";
const inDoubt = {
	status: "proposed" as const,
	dueOn: "2027-01-27",
	earliestOn: today,
	alternative: {
		dueOn: today,
		counting: "calendar_days" as const,
		recess: "runs" as const,
	},
};

test("com duas datas possíveis, a mais cedo vem na frente", () => {
	expect(describeDates(inDoubt, today)).toEqual({
		date: today,
		when: "pode vencer hoje",
		later: "2027-01-27",
	});
	expect(describeDates(inDoubt, "2026-12-31").when).toBe(
		"pode ter vencido há 3 dias",
	);
});

test("vale igual quando a data mais cedo é a da própria conta", () => {
	const flipped = {
		...inDoubt,
		dueOn: today,
		alternative: { ...inDoubt.alternative, dueOn: "2027-01-27" },
	};
	expect(describeDates(flipped, today)).toEqual(describeDates(inDoubt, today));
});

test("confirmado, ou sem dúvida, tem uma data só", () => {
	const confirmed = {
		...inDoubt,
		status: "open" as const,
		earliestOn: "2027-01-27",
	};
	expect(describeDates(confirmed, today)).toEqual({
		date: "2027-01-27",
		when: "vence em 30 dias",
		later: null,
	});
	expect(
		describeDates({ ...inDoubt, dueOn: today, alternative: null }, today).when,
	).toBe("vence hoje");
});

test("sem caso, mostra o processo e o tribunal", () => {
	const origin = {
		caseId: null,
		caseTitle: null,
		cnjNumber: "50012344620258130024",
		courtCode: "TJMG",
	};
	expect(describeOrigin(origin)).toBe(
		"Processo 5001234-46.2025.8.13.0024, TJMG. Sem caso",
	);
	expect(describeOrigin({ ...origin, cnjNumber: null, courtCode: null })).toBe(
		"Sem caso vinculado",
	);
	expect(
		describeOrigin({ ...origin, caseId: "c", caseTitle: "Joana x Banco" }),
	).toBe("Joana x Banco");
});

test("item para ler com sinal de prazo não passa por simples leitura", () => {
	expect(mayBeRealDeadline({ title: "Analisar publicação (Intimação)" })).toBe(
		false,
	);
	expect(mayBeRealDeadline({ title: "Conferir prazo: contestação" })).toBe(
		true,
	);
});
