import { type CivilDate, civilDate } from "@rito/module-kit";
import { fold } from "./text.ts";

/**
 * Procura prazos no texto de uma publicação. O texto vem de fora: é só dado, nada nele é executado
 * nem obedecido. O que não for entendido com segurança vira aviso, nunca silêncio.
 */

export interface TermFinding {
	kind: "days" | "hours" | "date" | "unclear";
	/** Dias ou horas; 0 quando não há número. */
	amount: number;
	/** `null` se o texto não diz se os dias são úteis ou corridos. */
	counting: "business_days" | "calendar_days" | null;
	/** Só em `date`: data escrita no texto. */
	dueOn: CivilDate | null;
	act: string;
	/** Trecho original que justifica o achado. */
	excerpt: string;
	/** Pode não ser prazo para a parte, como o tempo de suspensão do processo. */
	doubtful: boolean;
	warnings: string[];
}

export interface ParsedNotice {
	findings: TermFinding[];
	/** Avisos que valem para a publicação inteira. */
	warnings: string[];
	/** Sinais de matéria em que o prazo corre em dias corridos (CPP, art. 798; ECA, art. 152, § 2º). */
	criminalSigns: boolean;
	/** Início do texto, para quando nenhum prazo foi achado. */
	summary: string;
}

const MAX_TEXT = 200_000;
const MAX_FINDINGS = 12;

export function parseNotice(raw: string, court = ""): ParsedNotice {
	const text = cleanText(raw.slice(0, MAX_TEXT));
	const folded = fold(text);
	const findings: TermFinding[] = [];
	const mentions: string[] = [];

	for (const match of folded.matchAll(DURATION)) {
		const found = readDuration(text, folded, match);
		if (found === "ignore") continue;
		if (typeof found === "string") mentions.push(found);
		else findings.push(found);
	}
	for (const match of folded.matchAll(FIXED_DATE)) {
		const [, day = "", month = "", year = ""] = match;
		const date = `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
		if (!civilDate.safeParse(date).success) continue;
		findings.push({
			...located(text, folded, match),
			kind: "date",
			amount: 0,
			counting: null,
			dueOn: date,
			warnings: ["A data está escrita no texto; não foi calculada."],
		});
	}
	for (const match of folded.matchAll(NAMED_TERM)) {
		findings.push({
			...located(text, folded, match),
			kind: "days",
			amount: NAMED_DAYS[match[0]] ?? 0,
			counting: null,
			dueOn: null,
			warnings: [],
		});
	}
	const warnings: string[] = [];
	const legal = LEGAL_TERM.exec(folded);
	if (legal && findings.length > 0) {
		warnings.push(
			"O texto também fala em prazo legal sem dizer quantos dias. Confira se há outro prazo além deste.",
		);
	} else if (legal) {
		findings.push({
			...located(text, folded, legal),
			kind: "unclear",
			amount: 0,
			counting: null,
			dueOn: null,
			warnings: [
				"O texto fala em prazo legal, mas não diz quantos dias. Confira na lei qual é o prazo deste ato.",
			],
		});
	}

	const unique = deduplicate(findings);
	if (raw.length > MAX_TEXT) {
		warnings.push(
			"A publicação é muito longa e o Rito leu só o começo. Leia o texto inteiro.",
		);
	}
	if (unique.length > MAX_FINDINGS) {
		warnings.push(
			`A publicação cita ${unique.length} prazos e o Rito criou só os ${MAX_FINDINGS} primeiros. Leia o texto inteiro.`,
		);
	}
	if (mentions.length > 0) {
		warnings.push(
			`O texto também cita períodos que não viraram prazo: ${[...new Set(mentions)].slice(0, 5).join("; ")}.`,
		);
	}
	if (
		/\baudiencia\b/.test(folded) &&
		/\bdesign|\bmarcad|\bas \d/.test(folded)
	) {
		warnings.push("O texto fala em audiência. Confira a data e a agenda.");
	}
	return {
		findings: unique.slice(0, MAX_FINDINGS),
		warnings,
		criminalSigns: CRIMINAL.test(folded) || CRIMINAL.test(fold(court)),
		summary: clip(text, 0, 400),
	};
}

// --- Limpeza ----------------------------------------------------------------------------------

const ENTITIES: Record<string, string> = {
	nbsp: " ",
	amp: "&",
	lt: "<",
	gt: ">",
	quot: '"',
	ordm: "º",
	ordf: "ª",
	aacute: "á",
	eacute: "é",
	iacute: "í",
	oacute: "ó",
	uacute: "ú",
	atilde: "ã",
	otilde: "õ",
	acirc: "â",
	ecirc: "ê",
	ocirc: "ô",
	agrave: "à",
	ccedil: "ç",
};

function cleanText(raw: string): string {
	return raw
		.replace(/<(?:style|script)\b[^>]*>[^<]*<\/(?:style|script)>/gi, " ")
		.replace(/<\/?[a-z][^<>]{0,2000}>/gi, " ")
		.replace(/&#(\d{1,6});/g, (_, code: string) => decode(Number(code)))
		.replace(/&#x([\da-f]{1,5});/gi, (_, code: string) =>
			decode(Number.parseInt(code, 16)),
		)
		.replace(/&([a-z]{2,8});/gi, (whole, name: string) => {
			const value = ENTITIES[name.toLowerCase()];
			if (!value) return whole;
			return /^[A-Z]/.test(name) ? value.toUpperCase() : value;
		})
		.normalize("NFC")
		.replace(/[\u200b-\u200d\u2060\ufeff\u00ad]/g, "")
		.replace(/[\s\p{Cc}]+/gu, " ")
		.trim();
}

function decode(code: number): string {
	return code > 31 && code <= 0x10ffff ? String.fromCodePoint(code) : " ";
}

// --- Números ----------------------------------------------------------------------------------

const NUMBER_WORDS: Record<string, number> = {
	um: 1,
	uma: 1,
	dois: 2,
	duas: 2,
	tres: 3,
	quatro: 4,
	cinco: 5,
	seis: 6,
	sete: 7,
	oito: 8,
	nove: 9,
	dez: 10,
	onze: 11,
	doze: 12,
	treze: 13,
	quatorze: 14,
	catorze: 14,
	quinze: 15,
	dezesseis: 16,
	dezessete: 17,
	dezoito: 18,
	dezenove: 19,
	vinte: 20,
	trinta: 30,
	quarenta: 40,
	cinquenta: 50,
	sessenta: 60,
	setenta: 70,
	oitenta: 80,
	noventa: 90,
	cem: 100,
	cento: 100,
	duzentos: 200,
	trezentos: 300,
};
// As mais longas primeiro, para "dezesseis" não virar "dez".
const WORD = Object.keys(NUMBER_WORDS)
	.sort((a, b) => b.length - a.length)
	.join("|");
const AMOUNT = `\\d{1,4}|(?:${WORD})(?: e (?:${WORD})){0,2}`;

function readNumber(value: string): number | null {
	if (/^\d+$/.test(value)) return Number(value);
	let total = 0;
	for (const word of value.split(" e ")) {
		const amount = NUMBER_WORDS[word.trim()];
		if (amount === undefined) return null;
		total += amount;
	}
	return total;
}

// --- Prazos -----------------------------------------------------------------------------------

/** "15 (quinze) dias úteis", "quinze dias", "48h", "dois (02) meses" */
const DURATION = new RegExp(
	`(?<![\\p{L}\\d.,/-])(${AMOUNT}) ?(?:\\( ?([^()]{1,40}?) ?\\) ?)?-?(dias?|horas?|hs?|mes(?:es)?|anos?)(?![\\p{L}\\d])`,
	"gu",
);
const FIXED_DATE =
	/\bate (?:o (?:proximo )?dia |a data de |dia )?(\d{1,2})[/.](\d{1,2})[/.](\d{4})\b/g;
const NAMED_TERM = /\b(?:triduo|quinquidio|octidio|decendio)\b/g;
const LEGAL_TERM =
	/\bprazos? lega(?:l|is)\b|\bprazo (?:da|de|previsto em) lei\b/;
const NAMED_DAYS: Record<string, number> = {
	triduo: 3,
	quinquidio: 5,
	octidio: 8,
	decendio: 10,
};
const CRIMINAL =
	/\bcrim(?:e|es|inal|inais)\b|\bpena(?:l|is)\b|\breu preso\b|\breus presos\b|\bmaria da penha\b|\bviolencia domestica\b|\b11\.?340\b|\btribunal do juri\b|\binfancia e (?:da )?juventude\b|\bato infracional\b|\bcpp\b/;

function readDuration(
	text: string,
	folded: string,
	match: RegExpExecArray,
): TermFinding | string | "ignore" {
	const [whole, first = "", inParentheses, unit = ""] = match;
	const start = match.index;
	const end = start + whole.length;
	const before = folded.slice(Math.max(0, start - 90), start);
	const after = folded.slice(end, end + 90);

	// Pena, multa e idade não são prazo processual.
	if (/^ ?-? ?multas?\b/.test(after)) return "ignore";
	if (/^ de (?:reclusao|detencao|prisao|idade)\b/.test(after)) return "ignore";

	const amount = readNumber(first);
	if (amount === null || amount === 0) return clip(text, start, end);
	const written =
		inParentheses === undefined ? null : readNumber(inParentheses.trim());

	// O ponto de "art." e de número não encerra a frase.
	const hasTerm =
		/\bprazos?\b(?:[^.;]|(?<=\b(?:art|arts|n|inc))\.|(?<=\d)\.(?=\d)){0,85}$/.test(
			before,
		);
	const hasPreposition =
		/\b(?:em(?: ate)?|no|nos|dentro de|dentro dos|ate|por|proximos|durante) $/.test(
			before,
		);
	const saysCounting = COUNTING.exec(after);
	const isPast = /\b(?:ha|faz|fazem|ultimos) (?:mais de |cerca de )?$/.test(
		before,
	);
	// "às 14h" e "até 18 horas" são horário, não prazo.
	if (unit.startsWith("h") && !hasTerm && /\b(?:as|ate|das) $/.test(before)) {
		return "ignore";
	}
	if (isPast || (!hasTerm && !hasPreposition && !saysCounting)) {
		return clip(text, start, end);
	}

	const warnings: string[] = [];
	let chosen = amount;
	if (written !== null && written !== amount) {
		chosen = Math.min(amount, written);
		warnings.push(
			`O número e o extenso não batem (${text.slice(start, end)}). Usei o menor.`,
		);
	}
	const range = RANGE.exec(before);
	const lowest = range?.[1] ? readNumber(range[1]) : null;
	if (lowest !== null && lowest > 0 && lowest < chosen) {
		chosen = lowest;
		warnings.push(
			`O texto dá mais de um número (${range?.[0]}${text.slice(start, end)}). Usei o menor.`,
		);
	}
	const doubtful = SUSPENSION.test(before);
	if (doubtful) {
		warnings.push(
			"Pode ser o tempo de suspensão do processo, e não um prazo para cumprir.",
		);
	}
	const around = `${before}${folded.slice(start, end)}${after}`;
	if (/\bem dobro\b|\bprazo dobrado\b/.test(around)) {
		warnings.push(
			"O texto fala em prazo em dobro. A data NÃO foi dobrada; confira se a dobra vale para o seu cliente.",
		);
	}
	if (/\bsucessiv/.test(around)) {
		warnings.push(
			"Prazo sucessivo: o da sua parte pode começar só depois do prazo da outra. A data considera que o seu é o primeiro.",
		);
	}
	const otherStart = OTHER_START.exec(after.slice(0, 80));
	if (otherStart) {
		warnings.push(
			`O texto indica outro início para a contagem ("${otherStart[0].trim()}"). A data foi contada da publicação.`,
		);
	}

	const located_ = { ...located(text, folded, match), doubtful };
	if (unit.startsWith("dia")) {
		return {
			...located_,
			kind: "days",
			amount: chosen,
			counting: saysCounting
				? /^ut/.test(saysCounting[1] ?? "")
					? "business_days"
					: "calendar_days"
				: null,
			dueOn: null,
			warnings,
		};
	}
	if (unit.startsWith("h")) {
		return {
			...located_,
			kind: "hours",
			amount: chosen,
			counting: null,
			dueOn: null,
			warnings,
		};
	}
	// "suspenso por 1 ano" e parecidos: mês e ano só viram prazo se o texto disser "prazo".
	if (!hasTerm) return clip(text, start, end);
	return {
		...located_,
		kind: "unclear",
		amount: 0,
		counting: null,
		dueOn: null,
		warnings: [
			...warnings,
			`O texto cita um prazo em meses ou anos (${text.slice(start, end)}), que o Rito não calcula. Confira a data.`,
		],
	};
}

/** "5 (cinco) a " antes de "10 dias" */
const RANGE = new RegExp(
	`(?<![\\p{L}\\d.,/-])(${AMOUNT}) ?(?:\\([^()]{1,40}\\) ?)?(?:a|ou) $`,
	"u",
);
const SUSPENSION = /\b(?:suspen|sobrest)[^.;]{0,80}$/;
const COUNTING =
	/^[ ,-]*(?:contad[oa]s |computad[oa]s )?(?:em |de |\()?(?:dias )?(uteis|util|corridos|corrido|continuos|consecutivos)\b/;
const OTHER_START =
	/\b(?:a contar|contad[oa]s?|a partir|apos|depois)\b[^.;,]{0,20}\b(?:juntada|transito|intimacao pessoal|audiencia|ciencia|citacao|laudo|deposito|vista|carga|termino|decurso)\b/;

// --- Ato e trecho -----------------------------------------------------------------------------

const ACTS: [RegExp, string][] = [
	[/\bcontrarrazo|\bcontra-razo/, "Contrarrazões"],
	[/\bcontestacao|\bcontestar|\bapresentar? defesa/, "Contestação"],
	[/\bembargos/, "Embargos"],
	[/\balegacoes finais|\bmemoriais|\brazoes finais/, "Alegações finais"],
	[/\bcontraminuta/, "Contraminuta"],
	[/\bimpugna/, "Impugnação"],
	[/\breplica/, "Réplica"],
	[/\bemenda|\bemendar/, "Emenda à inicial"],
	[/\brecorrer|\brecurso|\bapelacao|\bagravo/, "Recurso"],
	[/\bprovas?\b/, "Especificar provas"],
	[/\bquesitos/, "Quesitos"],
	[/\bpagar|\bpagamento|\brecolh|\bcustas|\bdeposit/, "Pagamento"],
	[/\bmanifest|\bdizer\b|\bfalar\b|\bvista\b/, "Manifestação"],
	[/\bjuntar|\bdocument/, "Juntar documentos"],
	[/\bcumpr/, "Cumprimento de decisão"],
];

function located(text: string, folded: string, match: RegExpExecArray) {
	const start = match.index;
	const end = start + match[0].length;
	const after = folded.slice(end, end + 140).split(/[.;]/)[0] ?? "";
	const before =
		folded
			.slice(Math.max(0, start - 140), start)
			.split(/[.;]/)
			.at(-1) ?? "";
	return {
		act: firstAct(after) ?? firstAct(before) ?? "Prazo",
		excerpt: clip(text, start - 180, end + 180),
		doubtful: false,
	};
}

/** O ato mais perto do prazo vence; a ordem da lista só desempata. */
function firstAct(part: string): string | null {
	let best: { index: number; act: string } | null = null;
	for (const [pattern, act] of ACTS) {
		const index = part.search(pattern);
		if (index >= 0 && (!best || index < best.index)) best = { index, act };
	}
	return best?.act ?? null;
}

function clip(text: string, from: number, to: number): string {
	const start = Math.max(0, from);
	const slice = text.slice(start, to).trim();
	return `${start > 0 && to - from > 60 ? "…" : ""}${slice}${to < text.length && to - from > 60 ? "…" : ""}`;
}

function deduplicate(findings: TermFinding[]): TermFinding[] {
	const seen = new Map<string, TermFinding>();
	for (const finding of findings) {
		const key = [
			finding.kind,
			finding.amount,
			finding.counting,
			finding.dueOn,
			finding.kind === "unclear" ? "" : finding.act,
		].join("|");
		const existing = seen.get(key);
		if (!existing) {
			seen.set(key, { ...finding });
			continue;
		}
		existing.warnings = [
			...new Set([
				...existing.warnings,
				...finding.warnings,
				"Este prazo aparece mais de uma vez no texto. Confira para qual parte ele vale.",
			]),
		];
	}
	return [...seen.values()];
}
