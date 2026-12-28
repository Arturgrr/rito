import { addDays, type CivilDate } from "@rito/module-kit";
import type { StoredCalculation } from "../persistence/schema.ts";
import {
	type CalculationInput,
	calculate,
	calculationInput,
	type OfficeClosure,
} from "./calculate.ts";
import { parseNotice, type TermFinding } from "./notice-parser.ts";
import { formatDate } from "./text.ts";

export interface NoticeInput {
	courtCode: string;
	availableOn: CivilDate;
	publishedOn: CivilDate;
	kind: string;
	court: string | null;
	text: string;
	republicationOf: string | null;
}

/** Prazo comum de recurso e manifestação (CPC, art. 1.003, § 5º). Acima dele, pode haver outro antes. */
const USUAL_DAYS = 15;

export interface Proposal {
	title: string;
	dueOn: CivilDate;
	calculation: StoredCalculation | null;
	excerpt: string;
	/** Sem os avisos da conta, que ficam em `calculation.result.warnings`. */
	warnings: string[];
}

/** Transforma uma publicação em propostas de prazo. Sempre devolve ao menos uma. */
export function proposalsFor(
	notice: NoticeInput,
	options: { criminalCase: boolean; closures: readonly OfficeClosure[] },
): Proposal[] {
	const parsed = parseNotice(notice.text, notice.court ?? "");
	const criminal = options.criminalCase || parsed.criminalSigns;
	const shared = [...parsed.warnings];
	if (notice.republicationOf) {
		shared.unshift(
			"Republicação: o prazo pode ter recomeçado, ou pode valer o da primeira publicação. O prazo anterior não foi alterado; confira qual vale e, na dúvida, cumpra o que vence antes.",
		);
	}
	const context = { notice, criminal, closures: options.closures };

	const usual = compute(context, {
		days: USUAL_DAYS,
		counting: "business_days",
	}).result.dueOn;
	const proposals: Proposal[] = [];
	let hasNearTerm = false;
	for (const finding of parsed.findings) {
		if (finding.dueOn && finding.dueOn < notice.availableOn) {
			shared.push(
				`O texto cita a data ${formatDate(finding.dueOn)}, anterior à publicação. Ela não virou prazo.`,
			);
			continue;
		}
		const proposal = proposalFor(finding, context);
		if (!finding.doubtful && proposal.dueOn <= usual) hasNearTerm = true;
		proposals.push(proposal);
	}
	if (!hasNearTerm) {
		const provisional = provisionalDate(context);
		proposals.push({
			title: `Analisar publicação${notice.kind ? ` (${notice.kind.slice(0, 60)})` : ""}`,
			dueOn: provisional.dueOn,
			calculation: null,
			excerpt: parsed.summary,
			warnings: [
				proposals.length === 0
					? "O Rito não achou prazo nesta publicação. Leia o texto e decida."
					: "O Rito só achou prazo longo ou duvidoso nesta publicação. Leia o texto e veja se há prazo mais curto, como o de recurso.",
				...provisional.warnings,
			],
		});
	}
	return proposals.map((proposal) => ({
		...proposal,
		warnings: [...new Set([...proposal.warnings, ...shared])],
	}));
}

interface Context {
	notice: NoticeInput;
	criminal: boolean;
	closures: readonly OfficeClosure[];
}

function proposalFor(finding: TermFinding, context: Context): Proposal {
	const { excerpt } = finding;
	if (finding.kind === "date" && finding.dueOn) {
		return {
			title: `${finding.act}: até ${formatDate(finding.dueOn)}`,
			dueOn: finding.dueOn,
			calculation: null,
			excerpt,
			warnings: finding.warnings,
		};
	}
	if (finding.kind === "hours") {
		const due = hoursDate(finding.amount, context);
		return {
			title: `${finding.act}: ${finding.amount} horas`,
			dueOn: due.dueOn,
			calculation: null,
			excerpt,
			warnings: [
				"Prazo em horas corre de minuto a minuto desde a intimação (Código Civil, art. 132, § 4º). O Rito só mostra o dia mais cedo; confira a hora e cumpra o quanto antes.",
				...finding.warnings,
				...due.warnings,
			],
		};
	}
	if (finding.kind === "unclear" || finding.amount > 3650) {
		const provisional = provisionalDate(context);
		return {
			title: `Conferir prazo: ${finding.act}`,
			dueOn: provisional.dueOn,
			calculation: null,
			excerpt,
			warnings: [...finding.warnings, ...provisional.warnings],
		};
	}

	const counting =
		finding.counting ?? (context.criminal ? "calendar_days" : "business_days");
	const calculation = compute(context, {
		days: finding.amount,
		counting,
		// Em matéria penal o prazo pode não parar no recesso: usa a data mais cedo.
		recess: context.criminal ? "runs" : undefined,
	});
	const warnings = [...finding.warnings];
	if (!finding.counting && context.criminal) {
		const business = compute(context, {
			days: finding.amount,
			counting: "business_days",
		});
		warnings.push(
			`Parece matéria penal ou infracional, então contei em dias corridos. Se for cível, em dias úteis, vence em ${formatDate(business.result.dueOn)}.`,
		);
	} else if (!finding.counting) {
		const calendar = compute(context, {
			days: finding.amount,
			counting: "calendar_days",
		});
		warnings.push(
			`O texto não diz se os dias são úteis ou corridos. Contei em dias úteis (CPC, art. 219; CLT, art. 775). Se não for prazo processual, como o pagamento de um acordo, conta em dias corridos e vence em ${formatDate(calendar.result.dueOn)}.`,
		);
	}
	const unit = `${finding.amount === 1 ? "dia" : "dias"} ${
		counting === "business_days"
			? finding.amount === 1
				? "útil"
				: "úteis"
			: finding.amount === 1
				? "corrido"
				: "corridos"
	}`;
	return {
		title: `${finding.act}: ${finding.amount} ${unit}`,
		dueOn: calculation.result.dueOn,
		calculation,
		excerpt,
		warnings,
	};
}

/** Calcula a partir da publicação mais cedo entre a do Rito e a informada pelo tribunal. */
function compute(
	{ notice, closures }: Context,
	term: Pick<CalculationInput, "days" | "counting" | "recess">,
): StoredCalculation {
	const base = { courtCode: notice.courtCode, ...term };
	const input = calculationInput.parse({
		...base,
		availableOn: notice.availableOn,
	});
	const result = calculate(input, closures);
	if (
		notice.publishedOn >= result.publishedOn ||
		notice.publishedOn < notice.availableOn
	) {
		return { input, result };
	}
	const earlier = calculationInput.parse({
		...base,
		publishedOn: notice.publishedOn,
	});
	const recalculated = calculate(earlier, closures);
	return {
		input: earlier,
		result: {
			...recalculated,
			warnings: [
				`A fonte informou publicação em ${formatDate(notice.publishedOn)}, antes da calculada (${formatDate(result.publishedOn)}). Usei a mais cedo.`,
				...recalculated.warnings,
			],
		},
	};
}

/** Sem prazo claro, vence no primeiro dia útil depois da publicação, sem parar no recesso. */
function provisionalDate(context: Context) {
	const { result } = compute(context, {
		days: 1,
		counting: "calendar_days",
		recess: "runs",
	});
	return {
		dueOn: result.dueOn,
		warnings: [
			`A data é provisória, só para a publicação não passar em branco: é o primeiro dia útil depois da publicação (${formatDate(result.publishedOn)}).`,
			...result.warnings,
		],
	};
}

/** Último dia útil que cabe nas horas dadas; nunca antes do primeiro dia útil depois da publicação. */
function hoursDate(hours: number, context: Context) {
	const wholeDays = Math.min(Math.floor(hours / 24), 365);
	const at = (days: number) =>
		compute(context, { days, counting: "business_days", recess: "runs" })
			.result;
	let chosen = at(1);
	const limit = addDays(chosen.publishedOn, wholeDays);
	for (let days = 2; days <= wholeDays; days++) {
		const next = at(days);
		if (next.dueOn > limit) break;
		chosen = next;
	}
	return chosen;
}
