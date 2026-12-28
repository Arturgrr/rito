import { addDays } from "@rito/module-kit";
import type { StoredCalculation, StoredTerm } from "../persistence/schema.ts";
import {
	type CalculationInput,
	calculate,
	type OfficeClosure,
} from "./calculate.ts";
import { formatDate } from "./text.ts";

export interface TermContext {
	/** `null`: o módulo de casos não respondeu. Conta como penal, que vence antes. */
	criminalCase: boolean | null;
	closures: readonly OfficeClosure[];
}

type Result = StoredCalculation["result"];

/**
 * Data de um prazo achado em publicação. Todos os avisos que dependem da conta saem daqui, para sumirem
 * junto com ela quando a data for refeita.
 */
export function computeTerm(
	term: StoredTerm,
	context: TermContext,
): StoredCalculation {
	const computed =
		term.kind === "days"
			? daysOf(term, context)
			: term.kind === "hours"
				? hoursOf(term, context.closures)
				: provisionalOf(term, context.closures);
	const unknown =
		context.criminalCase === null && term.kind === "days"
			? [
					"Não consegui consultar o caso deste processo. Se for matéria penal, o prazo corre em dias corridos e vence antes; por isso usei a data mais cedo. O Rito tenta de novo sozinho.",
				]
			: [];
	return {
		...computed,
		result: {
			...computed.result,
			warnings: [...unknown, ...computed.result.warnings],
		},
		term,
		criminalCase: context.criminalCase,
	};
}

/** Refaz a conta guardada com os feriados de agora. */
export function recalculate(
	calculation: StoredCalculation,
	closures: readonly OfficeClosure[],
): StoredCalculation {
	const { input, term, criminalCase = false } = calculation;
	return term
		? computeTerm(term, { criminalCase, closures })
		: { input, result: calculate(input, closures) };
}

/** "15 dias úteis", "48 horas" */
export function termLabel(calculation: StoredCalculation): string {
	const { input, term } = calculation;
	if (term?.kind === "hours") return `${term.amount} horas`;
	const one = input.days === 1;
	const kind =
		input.counting === "business_days"
			? one
				? "útil"
				: "úteis"
			: one
				? "corrido"
				: "corridos";
	return `${input.days} ${one ? "dia" : "dias"} ${kind}`;
}

function daysOf(
	term: StoredTerm,
	{ criminalCase, closures }: TermContext,
): StoredCalculation {
	const { amount: days, counting } = term;
	const criminal = term.criminalSigns || criminalCase !== false;
	const business = () =>
		compute(term, { days, counting: "business_days" }, closures);
	const calendar = () =>
		compute(
			term,
			{
				days,
				counting: "calendar_days",
				// Em matéria penal o prazo pode não parar no recesso: usa a data mais cedo.
				...(criminal && { recess: "runs" }),
			},
			closures,
		);
	if (counting === "calendar_days") return calendar();
	if (counting === "business_days" && !criminal) return business();

	const [inBusiness, inCalendar] = [business(), calendar()];
	const dates = `Em dias corridos, vence em ${formatDate(inCalendar.result.dueOn)}; em dias úteis, em ${formatDate(inBusiness.result.dueOn)}.`;
	if (counting === null && !criminal) {
		return either(
			inBusiness,
			inCalendar,
			term.procedural
				? null
				: `O texto não diz se os dias são úteis ou corridos. Contei em dias úteis. Se não for prazo do processo, como o pagamento de um acordo, conta em dias corridos e vence em ${formatDate(inCalendar.result.dueOn)}.`,
		);
	}
	const earlier =
		inBusiness.result.dueOn < inCalendar.result.dueOn ? inBusiness : inCalendar;
	return either(
		earlier,
		earlier === inBusiness ? inCalendar : inBusiness,
		counting === "both" && !criminal
			? `O texto fala em dias úteis e em dias corridos. ${dates} Usei a mais cedo.`
			: `${
					criminalCase === null && !term.criminalSigns
						? "Pode ser matéria penal"
						: "Parece matéria penal ou infracional"
				}, em que o prazo corre em dias corridos (CPP, art. 798)${
					counting === "business_days" ? ", mas o texto diz dias úteis" : ""
				}. ${dates} Usei a mais cedo.`,
	);
}

function either(
	chosen: StoredCalculation,
	other: StoredCalculation,
	warning: string | null,
): StoredCalculation {
	const { dueOn } = other.result;
	return {
		...chosen,
		result: {
			...chosen.result,
			alternative:
				dueOn === chosen.result.dueOn
					? null
					: {
							dueOn,
							counting: other.input.counting,
							recess:
								other.input.recess ??
								(other.input.counting === "business_days"
									? "suspends"
									: "runs"),
						},
			warnings: warning
				? [warning, ...chosen.result.warnings]
				: chosen.result.warnings,
		},
	};
}

/** Calcula a partir da publicação mais cedo entre a do Rito e a informada pelo tribunal. */
function compute(
	term: StoredTerm,
	count: Pick<CalculationInput, "days" | "counting" | "recess">,
	closures: readonly OfficeClosure[],
): StoredCalculation {
	const { courtCode, availableOn, publishedOn } = term;
	const base = { courtCode, doubled: false, ...count };
	const input = { ...base, availableOn };
	const result = calculate(input, closures);
	if (publishedOn >= result.publishedOn || publishedOn < availableOn) {
		return { input, result };
	}
	const earlier = { ...base, publishedOn };
	const recalculated = calculate(earlier, closures);
	return {
		input: earlier,
		result: {
			...recalculated,
			warnings: [
				`A fonte informou publicação em ${formatDate(publishedOn)}, antes da calculada (${formatDate(result.publishedOn)}). Usei a mais cedo.`,
				...recalculated.warnings,
			],
		},
	};
}

/** Primeiro dia útil depois da publicação, sem parar no recesso. */
function firstDay(
	term: StoredTerm,
	closures: readonly OfficeClosure[],
): StoredCalculation {
	return compute(
		term,
		{ days: 1, counting: "calendar_days", recess: "runs" },
		closures,
	);
}

/** Data que não é "N dias": os avisos da conta em dias, como o do recesso, não fazem sentido nela. */
const onlyWarning = (
	calculation: StoredCalculation,
	warning: string,
	changes: Partial<Result> = {},
): StoredCalculation => ({
	...calculation,
	result: {
		...calculation.result,
		...changes,
		alternative: null,
		warnings: [warning],
	},
});

function provisionalOf(
	term: StoredTerm,
	closures: readonly OfficeClosure[],
): StoredCalculation {
	const first = firstDay(term, closures);
	return onlyWarning(
		first,
		`A data é provisória, só para a publicação não passar em branco: é o primeiro dia útil depois da publicação (${formatDate(first.result.publishedOn)}).`,
	);
}

/** Último dia útil que cabe nas horas dadas. Menos de um dia vence no próprio dia da publicação. */
function hoursOf(
	term: StoredTerm,
	closures: readonly OfficeClosure[],
): StoredCalculation {
	const warning =
		"Prazo em horas corre de minuto a minuto desde a intimação (Código Civil, art. 132, § 4º). O Rito só mostra o dia mais cedo; confira a hora e cumpra o quanto antes.";
	const wholeDays = Math.min(Math.floor(term.amount / 24), 365);
	const first = firstDay(term, closures);
	const { publishedOn } = first.result;
	if (wholeDays === 0) {
		return onlyWarning(first, warning, {
			startsOn: publishedOn,
			dueOn: publishedOn,
			skipped: first.result.skipped.filter(({ date }) => date < publishedOn),
		});
	}
	let chosen = first;
	const limit = addDays(publishedOn, wholeDays);
	for (let days = 2; days <= wholeDays; days++) {
		const next = compute(
			term,
			{ days, counting: "business_days", recess: "runs" },
			closures,
		);
		if (next.result.dueOn > limit) break;
		chosen = next;
	}
	return onlyWarning(chosen, warning);
}
