import type { CivilDate } from "@rito/module-kit";
import {
	cleanText,
	readDates,
	readQuantity,
	type Token,
	tokenize,
	type WrittenDate,
} from "./notice-text.ts";
import { fold } from "./text.ts";

/**
 * Procura prazos no texto de uma publicação. O texto vem de fora: é só dado, nada nele é executado
 * nem obedecido.
 *
 * Regra que não pode quebrar: nenhum número, data ou "prazo" que não foi entendido some. Ou vira prazo,
 * ou liga `mustReview`, que cria o item "Analisar publicação" com data curta.
 */

export type TermCounting = "business_days" | "calendar_days" | "both" | null;

export interface TermFinding {
	/** `before`: contado para trás, a partir de uma audiência ou perícia. */
	kind: "days" | "hours" | "date" | "before" | "unclear";
	/** Dias ou horas; 0 quando não há número. */
	amount: number;
	/** `null` se o texto não diz se os dias são úteis ou corridos; `both` se diz os dois. */
	counting: TermCounting;
	/** `date`: a data escrita. `before`: as datas que podem ser a do ato. */
	dates: CivilDate[];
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
	/** Sobrou algo que pode ser prazo: uma pessoa precisa ler o texto. */
	mustReview: boolean;
	/** Sinais de matéria em que o prazo corre em dias corridos (CPP, art. 798; ECA, art. 152, § 2º). */
	criminalSigns: boolean;
	/** Início do texto, para quando nenhum prazo foi achado. */
	summary: string;
}

const MAX_TEXT = 200_000;
const MAX_FINDINGS = 30;

type Unit = "days" | "hours" | "weeks" | "months";

/** Um ou mais números com a mesma unidade: "15 (quinze) dias", "5, 10 e 15 dias". */
interface Duration {
	amounts: number[];
	unit: Unit;
	start: number;
	end: number;
	ordinal: boolean;
	warnings: string[];
}

export function parseNotice(
	raw: string,
	court: string,
	/** Disponibilização: dá o ano de "até 10 de março" e separa data futura de passada. */
	reference: CivilDate,
): ParsedNotice {
	const text = cleanText(raw.slice(0, MAX_TEXT));
	const folded = fold(text);
	const tokens = tokenize(folded);
	const dates = readDates(folded, reference);
	for (const token of tokens) {
		if (dates.some((date) => overlaps(token, date))) token.used = true;
	}
	const durations = readDurations(tokens, folded);
	const calendarSomewhere = CALENDAR_SOMEWHERE.test(folded);

	const found: (TermFinding & { start: number; end: number })[] = [];
	const loose: string[] = [];
	const add = (
		span: { start: number; end: number },
		finding: Omit<TermFinding, "act" | "excerpt">,
	) => {
		found.push({
			...finding,
			...located(text, folded, span),
			start: span.start,
			end: span.end,
		});
	};

	for (const [index, duration] of durations.entries()) {
		const context = contextOf(folded, duration, durations[index + 1]?.start);
		if (isPublicationNotice(duration, context)) continue;
		if (isSomethingElse(text, duration, context)) {
			loose.push(clip(text, duration.start, duration.end));
			continue;
		}
		for (const finding of toFindings(duration, context, {
			calendarSomewhere,
			dates: dates.map(({ date }) => date).filter((date) => date > reference),
			quote: text.slice(duration.start, duration.end),
		})) {
			if (typeof finding === "string") loose.push(finding);
			else add(duration, finding);
		}
	}
	for (const match of folded.matchAll(NAMED_TERM)) {
		const start = match.index;
		add(
			{ start, end: start + match[0].length },
			{ ...plain, kind: "days", amount: NAMED_DAYS[match[0]] ?? 0 },
		);
	}
	for (const date of dates) {
		const role = dateRole(folded, date);
		if (role === "none") {
			if (
				date.date >= reference &&
				!DATE_OF_RECORD.test(beforeOf(folded, date))
			)
				loose.push(clip(text, date.start, date.end));
			continue;
		}
		add(date, {
			...plain,
			kind: "date",
			dates: [date.date],
			doubtful: role === "doubtful",
			warnings: [
				"A data está escrita no texto; não foi calculada.",
				...(date.guessedYear ? ["O texto não diz o ano dessa data."] : []),
				...(role === "doubtful" ? [DOUBTFUL] : []),
			],
		});
	}
	found.sort((a, b) => a.start - b.start);

	const warnings: string[] = [];
	const legal = LEGAL_TERM.exec(folded);
	if (legal && found.length > 0) {
		warnings.push(
			"O texto também fala em prazo legal sem dizer quantos dias. Confira se há outro prazo além deste.",
		);
	} else if (legal) {
		add(
			{ start: legal.index, end: legal.index + legal[0].length },
			{
				...plain,
				kind: "unclear",
				warnings: [
					"O texto fala em prazo legal, mas não diz quantos dias. Confira na lei qual é o prazo deste ato.",
				],
			},
		);
	}
	if (hasLoneTerm(folded, found, legal)) {
		warnings.push(
			"O texto fala em prazo em um trecho em que o Rito não achou quantos dias são. Leia o texto inteiro.",
		);
	}
	loose.push(...looseNumbers(tokens, text));
	if (IMMEDIATE.test(folded)) {
		warnings.push(
			"O texto pede algo imediato ou até um ato, sem dizer a data. Leia o texto inteiro.",
		);
	}
	if (raw.length > MAX_TEXT) {
		warnings.push(
			"A publicação é muito longa e o Rito leu só o começo. Leia o texto inteiro.",
		);
	}
	const unique = deduplicate(found);
	if (unique.length > MAX_FINDINGS) {
		warnings.push(
			`A publicação cita ${unique.length} prazos e o Rito criou só os ${MAX_FINDINGS} primeiros. Leia o texto inteiro.`,
		);
	}
	const mentions = [...new Set(loose)];
	if (mentions.length > 0) {
		warnings.push(
			`O texto também cita números e datas que não viraram prazo: ${mentions.slice(0, 8).join("; ")}${mentions.length > 8 ? " e outros" : ""}.`,
		);
	}
	const mustReview =
		warnings.length > 0 || unique.some((item) => item.doubtful);
	if (
		/\baudiencia\b/.test(folded) &&
		/\bdesign|\bmarcad|\bas \d/.test(folded)
	) {
		warnings.push("O texto fala em audiência. Confira a data e a agenda.");
	}
	return {
		findings: unique.slice(0, MAX_FINDINGS),
		warnings,
		mustReview,
		criminalSigns: CRIMINAL.test(folded) || CRIMINAL.test(fold(court)),
		summary: clip(text, 0, 400),
	};
}

const plain = {
	amount: 0,
	counting: null,
	dates: [],
	doubtful: false,
	warnings: [],
};
const DOUBTFUL =
	"O Rito não tem certeza de que isto é um prazo para cumprir. Leia o texto.";

// --- Números com unidade ----------------------------------------------------------------------

/** Palavras que podem ficar entre o número e "dias". */
const FILLER =
	/^(?:-|,|improrrogave(?:l|is)|uteis|corridos|continuos|consecutivos|seguidos|primeiros|proximos)$/;
const SEPARATOR = /^(?:,|e|ou|a|-|\/)$/;

function readDurations(tokens: Token[], folded: string): Duration[] {
	const durations: Duration[] = [];
	for (let at = 0; at < tokens.length; at++) {
		const previous = durations.at(-1);
		const read =
			readDuration(tokens, at) ?? readElliptical(tokens, at, folded, previous);
		if (!read) continue;
		for (const token of tokens.slice(at, read.next)) token.used = true;
		durations.push(read.duration);
		at = read.next - 1;
	}
	return durations;
}

function readDuration(tokens: readonly Token[], at: number) {
	const reference = isReference(tokens, at);
	const first = tokens[at];
	const amounts: number[] = [];
	const warnings: string[] = [];
	let ordinal = false;
	let next = at;
	const finish = (unit: Unit, end: number) => ({
		next: end,
		duration: {
			amounts: [...new Set(amounts)],
			unit,
			start: first?.start ?? 0,
			end: tokens[end - 1]?.end ?? 0,
			ordinal,
			warnings,
		},
	});
	// O limite só protege de texto hostil.
	for (let part = 0; part < 12; part++) {
		const quantity = readQuantity(tokens, next);
		// Em "art. 5, 10 dias" o primeiro número é do artigo.
		if (!quantity || (reference && part > 0)) return null;
		let { values } = quantity;
		ordinal ||= quantity.ordinal;
		next = quantity.next;
		let insideUnit: Unit | null = null;
		while (tokens[next]?.word === "(") {
			const close = tokens
				.slice(next, next + 12)
				.findIndex((token) => token.word === ")");
			if (close < 0) break;
			const inside = readQuantity(tokens, next + 1);
			const [written] = inside?.values ?? [];
			if (written !== undefined && !values.includes(written)) {
				values = [Math.min(written, ...values)];
				warnings.push("O número e o extenso não batem. Usei o menor.");
			}
			insideUnit ??= readUnit(tokens, inside?.next ?? next + 1)?.unit ?? null;
			next += close + 1;
		}
		amounts.push(...values);
		let unitAt = next;
		while (unitAt < next + 3 && FILLER.test(tokens[unitAt]?.word ?? "")) {
			unitAt++;
		}
		const unit = readUnit(tokens, unitAt);
		if (unit) return finish(unit.unit, unit.next);
		if (insideUnit) return finish(insideUnit, next);

		const from = next;
		while (next < from + 2 && SEPARATOR.test(tokens[next]?.word ?? "")) next++;
		if (
			tokens.slice(from, next).some(({ word }) => word === "a" || word === "ou")
		) {
			warnings.push("O texto dá mais de um número para este prazo.");
		}
		// Sem separador, só dígitos quebrados, como "1 5 dias".
		if (next === from && !/^\d/.test(tokens[next]?.word ?? "")) return null;
	}
	return null;
}

/** "15 dias para contestar e 5 para réplica": o segundo número usa a unidade do primeiro. */
function readElliptical(
	tokens: readonly Token[],
	at: number,
	folded: string,
	previous: Duration | undefined,
) {
	const quantity = isReference(tokens, at) ? null : readQuantity(tokens, at);
	const start = tokens[at]?.start ?? 0;
	if (!quantity || !previous || start - previous.end > 200) return null;
	let { next } = quantity;
	const close = tokens
		.slice(next, next + 8)
		.findIndex((token) => token.word === ")");
	if (tokens[next]?.word === "(" && close > 0) next += close + 1;
	const end = tokens[next - 1]?.end ?? start;
	if (
		!/^[ ,:-]*(?:para|ao?s?|uteis|corridos)\b/.test(folded.slice(end, end + 12))
	)
		return null;
	return {
		next,
		duration: {
			...previous,
			amounts: quantity.values,
			start,
			end,
			warnings: ["O texto não repete a unidade; usei a do prazo anterior."],
		},
	};
}

function readUnit(
	tokens: readonly Token[],
	at: number,
): { unit: Unit; next: number } | null {
	const word = tokens[at]?.word ?? "";
	const glued = tokens[at - 1]?.end === tokens[at]?.start;
	const unit: Unit | null = /^dias?$/.test(word)
		? "days"
		: /^(?:horas?|h|hs|hrs?)$/.test(word)
			? "hours"
			: /^semanas?$/.test(word)
				? "weeks"
				: /^(?:mes|meses|anos?)$/.test(word)
					? "months"
					: word === "d" && (glued || tokens[at + 2]?.word === "u")
						? "days"
						: null;
	if (!unit) return null;
	const [open, plural, close] = tokens.slice(at + 1, at + 4);
	const optionalPlural =
		open?.word === "(" &&
		/^(?:s|es)$/.test(plural?.word ?? "") &&
		close?.word === ")";
	return { unit, next: optionalPlural ? at + 4 : at + 1 };
}

const REFERENCE =
	/^(?:arts?|artigos?|lei|n|num|nº|numeros?|incisos?|itens|item|alinea|paragrafo|fls?|folhas?|ids?|eventos?|ev|sumulas?|temas?|tel|sala|cep|oab|cpf|cnpj|portaria|resolucao|provimento|enunciado|pagina|pag|vol|movimento|mov|seq|dia|processo|autos|§|\$)$/;

/** "art. 5", "fls. 10", "dia 8", "2ª Vara", "10%": o número é endereço ou valor, não duração. */
function isReference(tokens: readonly Token[], at: number): boolean {
	const token = tokens[at];
	const next = tokens[at + 1]?.word ?? "";
	if (/^(?:ª|%|§)$/.test(next)) return true;
	if (next === "a" && tokens[at + 1]?.start === token?.end) return true;
	let back = at - 1;
	while (/^(?:\.|º|°|s)$/.test(tokens[back]?.word ?? "") && back > at - 4) {
		back--;
	}
	return REFERENCE.test(tokens[back]?.word ?? "");
}

// --- O que a duração quer dizer ---------------------------------------------------------------

interface Context {
	before: string;
	after: string;
	/** Do número até o próximo prazo ou o fim da frase. */
	region: string;
	hasTerm: boolean;
}

function contextOf(
	folded: string,
	{ start, end }: Duration,
	nextStart = folded.length,
): Context {
	const before = folded.slice(Math.max(0, start - 120), start);
	const after = folded.slice(end, end + 120);
	const limit = folded.slice(end, Math.min(nextStart, end + 160));
	const sentence = /[.;](?= |$)/.exec(limit)?.index ?? limit.length;
	return {
		before,
		after,
		region: folded.slice(start, end + sentence),
		hasTerm: TERM_BEFORE.test(before),
	};
}

// O ponto de "art." e de número não encerra a frase.
const TERM_BEFORE =
	/\bprazos?\b(?:[^.;]|(?<=\b(?:art|arts|n|inc))\.|(?<=\d)\.(?=\d)){0,110}$/;
const PREPOSITION =
	/\b(?:em|no|nos|dentro (?:de|dos|do|em))(?:,? (?:ate|no maximo|o maximo|os?|as|proximos),?){0,3} $/;

/** "considera-se publicado no primeiro dia útil seguinte": rodapé do diário, não prazo. */
function isPublicationNotice(
	{ ordinal, amounts }: Duration,
	{ before }: Context,
): boolean {
	return (
		ordinal &&
		amounts[0] === 1 &&
		/\b(?:publica|disponibiliza|considera)\p{L}*[^.;]{0,100}$/u.test(before)
	);
}

/** Pena, idade, tempo passado, jornada e hora do relógio. Mesmo assim, uma pessoa precisa ler. */
function isSomethingElse(
	text: string,
	{ start, unit, amounts }: Duration,
	{ before, after, hasTerm }: Context,
): boolean {
	if (/^ ?-? ?multas?\b/.test(after)) return true;
	if (/^ de (?:reclusao|detencao|prisao|idade)\b/.test(after)) return true;
	if (hasTerm) return false;
	if (/(?<!sob )\bpena\b[^.;]{0,40}$/.test(before)) return true;
	if (
		/\b(?:ha|havia|faz|fazem|ultimos)(?: (?:mais|menos|cerca|pelo menos)(?: de)?)? $/.test(
			before,
		)
	) {
		return !/^ (?:uteis |corridos )?para\b/.test(after);
	}
	if (/^ atras\b/.test(after)) return true;
	if (unit !== "hours") return false;
	if (/^ ?\d/.test(after)) return true;
	if (
		/^ (?:extras?|semanais|diarias?|mensais|por (?:dia|semana))\b/.test(after)
	) {
		return true;
	}
	// "às 14h", "das 8h", "até às 18h". "em até 48 horas" é prazo; "as 48 horas", sem crase, também.
	const clock = /\b(as|das) $/.exec(before);
	const [hour = 0] = amounts;
	return (
		clock !== null &&
		hour <= 24 &&
		(clock[1] === "das" || hour < 24 || /[àá]/i.test(text.charAt(start - 3)))
	);
}

const BACKWARDS_AFTER =
	/^[^\p{L}\d]*(?:(?:uteis|corridos),? )?(?:antes|anterior(?:es)?|de antecedencia|previos|que anteced|precedentes)\b/u;
const BACKWARDS_BEFORE =
	/\bantecedencia(?: minima| maxima)?(?: de)?(?: ate| pelo menos)? $/;
const SUSPENSION = /\b(?:suspen|sobrest)[^.;]{0,80}$/;
const OTHER_START =
	/\b(?:a contar|contad[oa]s?|a partir|apos|depois)\b[^.;,]{0,20}\b(?:juntada|transito|intimacao pessoal|audiencia|ciencia|citacao|laudo|deposito|vista|carga|termino|decurso)\b/;

function toFindings(
	duration: Duration,
	context: Context,
	notice: { calendarSomewhere: boolean; dates: CivilDate[]; quote: string },
): (Omit<TermFinding, "act" | "excerpt"> | string)[] {
	const { before, after, hasTerm } = context;
	const { quote } = notice;
	const { unit } = duration;
	const counting =
		countingOf(duration, context) ??
		(notice.calendarSomewhere ? ("both" as const) : null);
	const doubtful =
		SUSPENSION.test(before) ||
		!(hasTerm || PREPOSITION.test(before) || SAYS_COUNTING.test(after));
	const warnings = [...duration.warnings.map((text) => `${text} (${quote})`)];
	if (doubtful) {
		warnings.push(
			SUSPENSION.test(before)
				? "Pode ser o tempo de suspensão do processo, e não um prazo para cumprir."
				: DOUBTFUL,
		);
	}
	if (duration.amounts.length > 1) {
		warnings.push(
			`O texto dá mais de um número (${quote}). Criei um prazo para cada; veja qual é o da sua parte.`,
		);
	}
	const around = `${before}${context.region}${after}`;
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

	if (unit === "months") {
		// "contrato de 2 anos" não é prazo; "prazo de 2 meses" é, mas o Rito não calcula.
		if (!hasTerm && !PREPOSITION.test(before)) return [quote];
		return [
			{
				...plain,
				kind: "unclear",
				doubtful: true,
				warnings: [
					...warnings,
					`O texto cita um prazo em meses ou anos (${quote}), que o Rito não calcula. Confira a data.`,
				],
			},
		];
	}
	const backwards =
		BACKWARDS_AFTER.test(after) || BACKWARDS_BEFORE.test(before);
	return duration.amounts.map((amount) => {
		if (amount === 0) return quote;
		if (backwards) {
			return {
				kind: "before",
				amount:
					unit === "hours"
						? Math.ceil(amount / 24)
						: unit === "weeks"
							? amount * 7
							: amount,
				counting,
				dates: notice.dates,
				doubtful: true,
				warnings,
			};
		}
		if (unit === "hours") {
			return { ...plain, kind: "hours", amount, doubtful, warnings };
		}
		if (unit === "weeks") {
			return {
				...plain,
				kind: "days",
				amount: amount * 7,
				counting: "calendar_days",
				doubtful,
				warnings: [
					...warnings,
					`O texto fala em semanas (${quote}). Contei 7 dias corridos para cada uma.`,
				],
			};
		}
		if (duration.ordinal) {
			return {
				...plain,
				kind: "days",
				amount,
				counting,
				doubtful: true,
				warnings: [
					...warnings,
					`O texto fala em "${quote}". Contei a partir da publicação; pode ser do mês ou de outro ato.`,
				],
			};
		}
		return { ...plain, kind: "days", amount, counting, doubtful, warnings };
	});
}

const SAYS_COUNTING =
	/^[ ,(-]*(?:contad[oa]s |computad[oa]s )?(?:em |de )?\(?(?:dias )?(?:uteis|util|corridos?|continuos?|consecutivos)\b/;
const BUSINESS =
	/\bdias? ?(?:\(s\) ?)?[(,]? ?(?:em dias )?ute?i[sl]\b|\buteis\b|\bd\. ?u\b/;
const CALENDAR =
	/\bcorrid[oa]s?\b|(?<!ato )\bcontinu[oa]s?\b|\bconsecutiv[oa]s\b|\bininterrupt[oa]s?\b|\bseguidos\b/;
const CALENDAR_SOMEWHERE = /\bdias (?:corridos|continuos|consecutivos)\b/;

function countingOf(
	duration: Duration,
	{ before, region }: Context,
): TermCounting {
	// "prazo corrido de 10 dias"
	const lead = /\bprazos?\b[^.;\d]*$/.exec(before)?.[0] ?? "";
	const calendar = CALENDAR.test(region) || CALENDAR.test(lead);
	const business = BUSINESS.test(region) || /\buteis\b/.test(lead);
	if (duration.unit !== "days") return null;
	if (calendar && business) return "both";
	return calendar ? "calendar_days" : business ? "business_days" : null;
}

const NAMED_DAYS: Record<string, number> = {
	biduo: 2,
	triduo: 3,
	quinquidio: 5,
	octidio: 8,
	decendio: 10,
	quinzena: 15,
	trintidio: 30,
};
const NAMED_TERM = new RegExp(
	`\\b(?:${Object.keys(NAMED_DAYS).join("|")})\\b`,
	"g",
);

// --- Datas escritas ---------------------------------------------------------------------------

const LAST_DAY =
	/\b(?:ate|fatal|final|limite|venc\p{L}*|encerra\p{L}*|expira\p{L}*|impreterivel\p{L}*|termino|termo)\b[^;]{0,60}$/u;
const NEAR_TERM = /\b(?:prazos?|ate)\b[^;]{0,140}$/;
const EVENT_DATE = /\b(?:antes|anterior(?:es)?|antecedencia)\b[^;]{0,100}$/;
const DATE_OF_RECORD =
	/\b(?:publica[dc]|disponibiliza[dc]|assinad|juntad|proferid|distribui[dc]|protocol(?:ad|o\b)|nascid)\p{L}*[^.;]{0,30}$/u;

function beforeOf(folded: string, { start }: { start: number }): string {
	const before = folded.slice(Math.max(0, start - 150), start);
	return before.split(/[.;](?= )/).at(-1) ?? "";
}

function dateRole(
	folded: string,
	date: WrittenDate,
): "last_day" | "doubtful" | "none" {
	const before = beforeOf(folded, date);
	if (EVENT_DATE.test(before)) return "none";
	if (LAST_DAY.test(before)) return "last_day";
	if (NEAR_TERM.test(before)) return "doubtful";
	return "none";
}

// --- O que sobrou -----------------------------------------------------------------------------

const LEGAL_TERM =
	/\bprazos? (?:lega(?:l|is)|regimenta(?:l|is)|recursa(?:l|is))\b|\bprazo (?:da|de|previsto (?:em|na)) lei\b/;
const IMMEDIATE = new RegExp(
	[
		String.raw`\bimediat[oa](?:mente)?\b|\bincontinenti\b|\burgen(?:te|cia)\b|\bsem demora\b|\bbrevidade\b`,
		String.raw`\b(?:ate|antes) (?:d?[ao] )?(?:data d[ao] )?(?:audiencia|pericia|sessao|vespera|julgamento)\b`,
		// Datas ditas sem número: "até sexta-feira", "amanhã", "no dia útil seguinte", "até o fim do mês"
		String.raw`\bhoje\b|\bamanha\b|\bdia (?:util )?(?:seguinte|subsequente|anterior)\b|\btodo dia\b|\bmensalmente\b`,
		String.raw`\b(?:segunda|terca|quarta|quinta|sexta)-? ?feira\b`,
		String.raw`\b(?:fim|final|termino) (?:d[ao]|dest[ae]|deste) (?:corrente )?(?:mes|semana|ano|quinzena|expediente|dia)\b`,
		String.raw`\b(?:proxim[ao]|mesm[ao]) (?:mes|semana|dia)\b`,
	].join("|"),
);

/** "prazo" sem número por perto, como "no prazo fixado na decisão". */
function hasLoneTerm(
	folded: string,
	found: readonly { start: number; end: number }[],
	legal: RegExpExecArray | null,
): boolean {
	const mentions = [...folded.matchAll(/\bprazos?\b/g)];
	for (const [position, { index }] of mentions.entries()) {
		const next = mentions[position + 1]?.index ?? folded.length;
		const before = folded.slice(Math.max(0, index - 40), index);
		const after = folded.slice(index, index + 24);
		if (
			/\b(?:decorr|transcorr|find|escoad|esgotad|expirad|decurso|suspens)\p{L}*[^.;]{0,20}$/u.test(
				before,
			) ||
			/^prazos? processua/.test(after) ||
			/\b(?:mesmo|referido|aludido|citado|est[ea]|ess[ea]|tal) $/.test(
				before,
			) ||
			legal?.index === index
		) {
			continue;
		}
		const near = found.some(
			(item) =>
				(item.start >= index &&
					item.start < next &&
					item.start - index < 170) ||
				(item.end <= index &&
					index - item.end < 40 &&
					!/[.;] /.test(folded.slice(item.end, index))),
		);
		if (!near) return true;
	}
	return false;
}

const NEAR_BEFORE = /^(?:prazos?|em|ate|dentro)$/;
const NEAR_AFTER = /^(?:dias?|horas?|h|semanas?|uteis|corridos)$/;

/** Números soltos perto de "prazo", "em" ou "dias", e "dias" sem número (texto truncado ou mal lido). */
function looseNumbers(tokens: readonly Token[], text: string): string[] {
	const found: string[] = [];
	const word = (at: number) => tokens[at]?.word ?? "";
	for (let at = 0; at < tokens.length; at++) {
		const token = tokens[at];
		if (!token || token.used) continue;
		const quote = () =>
			clip(text, Math.max(0, token.start - 15), token.end + 15);
		if (/^(?:dias|horas)$/.test(token.word)) {
			if (!/^(?:uteis|corridos|continuos)$/.test(word(at + 1)))
				found.push(quote());
			continue;
		}
		const isDigits = /^\d/.test(token.word);
		// "um", "uma" e "dois" quase sempre são artigo ou quantidade de coisas.
		if (/^(?:uma?|dois|duas)$/.test(token.word)) continue;
		if (!isDigits && !readQuantity(tokens, at)) continue;
		if (/^(?:segundo|quarto)$/.test(token.word)) continue;
		const isYear = /^(?:19|20)\d\d$/.test(token.word);
		const isCode = isDigits && !/^\d{1,4}$/.test(token.word);
		const nearUnit = [1, 2, 3, 4].some((step) =>
			NEAR_AFTER.test(word(at + step)),
		);
		const nearTerm = [1, 2, 3, 4, 5, 6].some((step) =>
			NEAR_BEFORE.test(word(at - step)),
		);
		if (
			isCode
				? NEAR_AFTER.test(word(at + 1))
				: !isYear && (nearUnit || nearTerm || endsAnAct(text, token))
		) {
			if (word(at - 1) !== "dia" && isReference(tokens, at)) continue;
			found.push(quote());
		}
	}
	return found;
}

/** "Manifeste-se, 05." ou "sendo os 5 primeiros para o autor": número sem unidade que ainda é prazo. */
function endsAnAct(text: string, { start, end }: Token): boolean {
	const after = fold(text.slice(end, end + 50)).replace(/^\s*\([^)]*\)/, "");
	if (/^\s*(?:primeir|ultim|restant)[oa]s\b/.test(after)) return true;
	if (!/^\s*(?:[.;,]|$)/.test(after)) return false;
	const clause = fold(text.slice(Math.max(0, start - 60), start))
		.split(/[.;]/)
		.at(-1);
	return firstAct(clause ?? "") !== null;
}

function overlaps(
	a: { start: number; end: number },
	b: { start: number; end: number },
): boolean {
	return a.start < b.end && b.start < a.end;
}

// --- Matéria penal ----------------------------------------------------------------------------

/** Engano aqui só adianta a data, e a outra aparece ao lado. "execução" sozinha é cível. */
const CRIMINAL = new RegExp(
	[
		String.raw`\b(?:crim(?:e|es|inal|inais|inoso|inosa)|jecrim|cpp)\b`,
		String.raw`(?<!\bclausula )(?<!\bclausulas )\bpena(?:l|is)\b`,
		String.raw`\bpres[oa]s?\b|\bprisao\b|\bcustodiad[oa]s?\b|\baudiencia de custodia\b`,
		String.raw`\bmaria da penha\b|\bviolencia (?:domestica|contra a mulher)\b|\bmedidas? protetivas?\b`,
		String.raw`\b(?:11\.?340|11\.?343|7\.?210)\b`,
		String.raw`\btribunal do juri\b|\bpronunciad[oa]s?\b|\bsentenca de pronuncia\b`,
		String.raw`\binfancia e (?:d?a )?juventude\b|\bat[oa]s? infraciona(?:l|is)\b|\bsocioeducativ|\bmenor infrator\b`,
		String.raw`\bdenuncia\b|\bdenunciad[oa]s?\b|\bacusad[oa]s?\b|\bacusacao\b|\bqueixa-crime\b`,
		String.raw`\bhabeas corpus\b|\bsentenciad[oa]s?\b|\bapenad[oa]s?\b|\bcondenad[oa]s? a pena\b`,
		String.raw`\btoxicos\b|\bentorpecentes?\b|\btrafico\b|\bcontravenc(?:ao|oes)\b`,
		String.raw`\bexecuc(?:ao|oes) (?:da |das |de )?penas?\b|\bguia de (?:execucao|recolhimento)\b`,
		String.raw`\bflagrante\b|\binquerito policial\b|\bliberdade provisoria\b|\blivramento condicional\b|\balvara de soltura\b`,
		String.raw`\bprogressao de regime\b|\bregime (?:aberto|semiaberto|fechado)\b|\bremicao\b|\bindulto\b`,
		String.raw`(?<!auxilio.)\breclusao\b|\bdetencao\b`,
	].join("|"),
);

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

function located(
	text: string,
	folded: string,
	{ start, end }: { start: number; end: number },
) {
	const after = folded.slice(end, end + 140).split(/[.;]/)[0] ?? "";
	const before =
		folded
			.slice(Math.max(0, start - 140), start)
			.split(/[.;]/)
			.at(-1) ?? "";
	return {
		act: firstAct(after) ?? firstAct(before) ?? "Prazo",
		excerpt: clip(text, start - 180, end + 180),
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
			finding.dates.join(),
			finding.kind === "unclear" ? "" : finding.act,
		].join("|");
		const existing = seen.get(key);
		if (!existing) {
			seen.set(key, { ...finding });
			continue;
		}
		existing.doubtful &&= finding.doubtful;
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
