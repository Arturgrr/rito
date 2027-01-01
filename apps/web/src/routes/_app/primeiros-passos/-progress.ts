import type { MarkedStep } from "./-queries.ts";

export const STEPS = [
	"account",
	"oab",
	"first_check",
	"deadline_rules",
	"alerts",
	"first_case",
	"fees",
	"agent",
] as const;
export type StepId = (typeof STEPS)[number];

/** O que já se sabe do escritório. `undefined`: ainda não carregou ou falhou. */
export interface Facts {
	marked: readonly MarkedStep[] | undefined;
	oabs: number | undefined;
	pushOn: boolean | undefined;
	cases: number | undefined;
	agreements: number | undefined;
	agents: number | undefined;
}

export interface GuideProgress {
	/** `undefined` é "não deu para saber", e nunca conta como pronto. */
	done: Record<StepId, boolean | undefined>;
	count: number;
	/** O primeiro que falta, na ordem do guia. */
	next: StepId | undefined;
}

const some = (total: number | undefined) =>
	total === undefined ? undefined : total > 0;

export function guideProgress(facts: Facts): GuideProgress {
	const marked = (step: MarkedStep) => facts.marked?.includes(step);
	const done: GuideProgress["done"] = {
		// Sem a verificação em duas etapas, esta tela nem abre.
		account: true,
		oab: some(facts.oabs),
		first_check: marked("first_check"),
		deadline_rules: marked("deadline_rules"),
		alerts: facts.pushOn || marked("alerts"),
		first_case: some(facts.cases),
		fees: some(facts.agreements),
		agent: some(facts.agents),
	};
	return {
		done,
		count: STEPS.filter((step) => done[step]).length,
		next: STEPS.find((step) => !done[step]),
	};
}
