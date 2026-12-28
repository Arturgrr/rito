import type { CivilDate } from "@rito/module-kit";
import type { StoredCalculation, StoredTerm } from "../persistence/schema.ts";
import { dateBefore } from "./calculate.ts";
import {
	type ParsedNotice,
	parseNotice,
	type TermFinding,
} from "./notice-parser.ts";
import { computeTerm, type TermContext, termLabel } from "./notice-term.ts";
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
const LONGEST_DAYS = 3650;

export interface Proposal {
	title: string;
	dueOn: CivilDate;
	calculation: StoredCalculation | null;
	excerpt: string;
	/** Sem os avisos da conta, que ficam em `calculation.result.warnings`. */
	warnings: string[];
}

/** Atos do processo: contam em dias úteis sem dúvida, fora da matéria penal. */
const PROCEDURAL = new Set([
	"Contrarrazões",
	"Contestação",
	"Embargos",
	"Alegações finais",
	"Contraminuta",
	"Impugnação",
	"Réplica",
	"Emenda à inicial",
	"Recurso",
	"Especificar provas",
	"Quesitos",
]);

type TermOf = (
	term: Pick<StoredTerm, "kind" | "amount" | "counting"> & { act?: string },
) => StoredCalculation;

/**
 * Transforma uma publicação em propostas de prazo; sempre ao menos uma. Em duas etapas porque ler um
 * texto grande demora e não pode segurar a transação que busca os feriados.
 */
export function readProposals(
	notice: NoticeInput,
): (context: TermContext) => Proposal[] {
	const parsed = parseNotice(
		notice.text,
		notice.court ?? "",
		notice.availableOn,
	);
	return (context) => proposalsFrom(notice, parsed, context);
}

function proposalsFrom(
	notice: NoticeInput,
	parsed: ParsedNotice,
	context: TermContext,
): Proposal[] {
	const termOf: TermOf = ({ act = "", ...term }) =>
		computeTerm(
			{
				...term,
				procedural: PROCEDURAL.has(act),
				criminalSigns: parsed.criminalSigns,
				courtCode: notice.courtCode,
				availableOn: notice.availableOn,
				publishedOn: notice.publishedOn,
			},
			context,
		);
	const provisional = termOf({
		kind: "provisional",
		amount: 0,
		counting: null,
	});
	const usual = termOf({
		kind: "days",
		amount: USUAL_DAYS,
		counting: "business_days",
	}).result.dueOn;

	const proposals: Proposal[] = [];
	const leftovers = [...parsed.warnings];
	let hasNearTerm = false;
	for (const finding of parsed.findings) {
		const [written] = finding.kind === "date" ? finding.dates : [];
		if (written && written < notice.availableOn) {
			leftovers.push(
				`O texto cita a data ${formatDate(written)}, anterior à publicação. Ela não virou prazo.`,
			);
			continue;
		}
		const proposal = proposalFor(finding, {
			notice,
			termOf,
			provisional,
			closures: context.closures,
		});
		if (!finding.doubtful && proposal.dueOn <= usual) hasNearTerm = true;
		proposals.push(proposal);
	}
	// Um item provisório já obriga a ler a publicação.
	let review = proposals.find(
		({ calculation }) => calculation?.term?.kind === "provisional",
	);
	if (!review && (parsed.mustReview || !hasNearTerm)) {
		review = {
			title: `Analisar publicação${notice.kind ? ` (${notice.kind.slice(0, 60)})` : ""}`,
			dueOn: provisional.result.dueOn,
			calculation: provisional,
			excerpt: parsed.summary,
			warnings: [
				proposals.length === 0
					? "O Rito não achou prazo nesta publicação. Leia o texto e decida."
					: hasNearTerm
						? "Pode haver outro prazo que o Rito não entendeu. Leia o texto inteiro."
						: "O Rito só achou prazo longo ou duvidoso nesta publicação. Leia o texto e veja se há prazo mais curto, como o de recurso.",
			],
		};
		proposals.push(review);
	}
	// Um aviso repetido em todos os itens deixa de ser lido: o que vale para a publicação sai uma vez.
	review?.warnings.push(...leftovers);
	(review ?? proposals[0])?.warnings.push(...parsed.notes);
	const shared = notice.republicationOf
		? [
				"Republicação: o prazo pode ter recomeçado, ou pode valer o da primeira publicação. O prazo anterior não foi alterado; confira qual vale e, na dúvida, cumpra o que vence antes.",
			]
		: [];
	return proposals.map((proposal) => ({
		...proposal,
		warnings: [...new Set([...shared, ...proposal.warnings])],
	}));
}

function proposalFor(
	finding: TermFinding,
	context: {
		notice: NoticeInput;
		termOf: TermOf;
		provisional: StoredCalculation;
		closures: TermContext["closures"];
	},
): Proposal {
	const { excerpt, act } = finding;
	const warnings = [...finding.warnings];
	const [firstDate] = finding.dates.toSorted();
	if (finding.kind === "date" && firstDate) {
		return {
			title: `${act}: até ${formatDate(firstDate)}`,
			dueOn: firstDate,
			calculation: null,
			excerpt,
			warnings,
		};
	}
	if (finding.kind === "before") {
		return beforeEvent(finding, firstDate, context);
	}
	if (
		(finding.kind === "days" && finding.amount <= LONGEST_DAYS) ||
		finding.kind === "hours"
	) {
		const calculation = context.termOf({
			kind: finding.kind,
			amount: finding.amount,
			counting: finding.counting,
			act,
		});
		return {
			title: `${act}: ${termLabel(calculation)}`,
			dueOn: calculation.result.dueOn,
			calculation,
			excerpt,
			warnings,
		};
	}
	return {
		title: `Conferir prazo: ${act}`,
		dueOn: context.provisional.result.dueOn,
		calculation: context.provisional,
		excerpt,
		warnings,
	};
}

/** "até 10 dias antes da audiência": conta para trás. Sem saber a data do ato, fica a provisória. */
function beforeEvent(
	finding: TermFinding,
	eventOn: CivilDate | undefined,
	context: {
		notice: NoticeInput;
		provisional: StoredCalculation;
		closures: TermContext["closures"];
	},
): Proposal {
	const { act, amount, excerpt, warnings } = finding;
	const { notice, provisional } = context;
	const title = `${act}: ${amount} ${amount === 1 ? "dia" : "dias"} antes do ato`;
	const count = (counting: "business_days" | "calendar_days") =>
		eventOn && amount <= LONGEST_DAYS
			? dateBefore(
					{ courtCode: notice.courtCode, eventOn, days: amount, counting },
					context.closures,
				)
			: null;
	const inCalendar = count("calendar_days");
	const inBusiness = count("business_days");
	const dueOn = finding.counting === "calendar_days" ? inCalendar : inBusiness;
	if (!eventOn || !dueOn || !inCalendar) {
		return {
			title,
			dueOn: provisional.result.dueOn,
			calculation: provisional,
			excerpt,
			warnings: [
				"Este prazo é contado para trás, a partir de uma audiência, perícia ou outro ato, e o Rito não achou a data dele. Confira e corrija o vencimento.",
				...warnings,
			],
		};
	}
	const counted = [
		`Prazo contado para trás a partir de ${formatDate(eventOn)}. Confira se é a data certa do ato e se os dias são úteis ou corridos (em dias corridos, vence em ${formatDate(inCalendar)}).`,
		...warnings,
	];
	if (dueOn > provisional.result.publishedOn) {
		return { title, dueOn, calculation: null, excerpt, warnings: counted };
	}
	return {
		title,
		dueOn: provisional.result.dueOn,
		calculation: provisional,
		excerpt,
		warnings: [
			`Contado para trás, este prazo venceria em ${formatDate(dueOn)}, antes ou no dia da publicação. Trate como urgente.`,
			...counted,
		],
	};
}
