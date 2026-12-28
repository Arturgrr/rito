import { addDays, type CivilDate } from "@rito/module-kit";
import {
	cleanText,
	RECENT_DAYS,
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
	/** O que sobrou sem o Rito entender. */
	warnings: string[];
	/** Lembretes que não obrigam a reler o texto. */
	notes: string[];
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
	markDates(tokens, dates);
	const nextDate = dates
		.map(({ date }) => date)
		.filter((date) => date > reference)
		.reduce<CivilDate | null>(
			(first, date) => (first && first < date ? first : date),
			null,
		);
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
		const other = isSomethingElse(text, duration, context);
		if (other === "maybe") {
			loose.push(clip(text, duration.start, duration.end));
		}
		if (other !== "no") continue;
		for (const finding of toFindings(duration, context, {
			calendarSomewhere,
			dates: nextDate ? [nextDate] : [],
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
			if (!isRecordDate(folded, date, reference))
				loose.push(clip(text, date.start, date.end));
			continue;
		}
		const past = date.date < reference;
		const isRecent =
			role === "last_day" &&
			date.date >= addDays(reference, -RECENT_DAYS) &&
			!PERIOD_END.test(beforeOf(folded, date));
		if (past && (date.guessedYear || isRecent)) {
			add(date, {
				...plain,
				kind: "unclear",
				doubtful: true,
				warnings: [
					`O texto diz "${text.slice(date.start, date.end)}", e essa data acabou de passar. Confira já.`,
				],
			});
			continue;
		}
		// "Prazo de 5 dias. Carta devolvida em 18/02": data de um fato, não de um prazo.
		if (past && role === "doubtful") continue;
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
	const spans = found.map(({ start, end }) => ({ start, end }));
	const legal = [...folded.matchAll(LEGAL_TERM)].find(
		(match) =>
			!/^,? ?(?:de|:|-|\()? ?(?=\d|\p{L}+ (?:\(|dias|horas))/u.test(
				folded.slice(match.index + match[0].length),
			),
	);
	if (legal && found.length > 0) {
		warnings.push(
			"O texto também fala em prazo legal sem dizer quantos dias. Confira se há outro prazo.",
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
	if (hasLoneTerm(folded, spans, legal?.index)) {
		warnings.push(
			"O texto fala em prazo em um trecho em que o Rito não achou quantos dias são.",
		);
	}
	loose.push(...looseNumbers(tokens, text));
	if (IMMEDIATE.test(withoutFooter(folded))) {
		warnings.push(
			"O texto pede algo imediato, ou até um dia ou ato, sem dizer a data.",
		);
	}
	if (raw.length > MAX_TEXT) {
		warnings.push("A publicação é muito longa e o Rito leu só o começo.");
	}
	const unique = deduplicate(found);
	if (unique.length > MAX_FINDINGS) {
		warnings.push(
			`A publicação cita ${unique.length} prazos e o Rito criou só os ${MAX_FINDINGS} primeiros.`,
		);
	}
	const mentions = [...new Set(loose)];
	if (mentions.length > 0) {
		warnings.push(
			`O texto também cita: ${mentions.slice(0, 8).join("; ")}${mentions.length > 8 ? " e outros" : ""}.`,
		);
	}
	const mustReview =
		warnings.length > 0 || unique.some((item) => item.doubtful);
	const notes: string[] = [];
	const order = openOrder(text, folded, spans);
	if (order && spans.length > 0) {
		notes.push(
			`O texto também manda fazer algo sem dizer o prazo: "${order}". Confira.`,
		);
	}
	if (
		/\baudiencia\b/.test(folded) &&
		/\bdesign|\bmarcad|\bas \d/.test(folded)
	) {
		notes.push("O texto fala em audiência. Confira a data e a agenda.");
	}
	return {
		findings: unique.slice(0, MAX_FINDINGS),
		warnings,
		notes,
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

const FOOTER =
	/\b(?:considera\p{L}*[^.;]{0,100}|(?:publica|disponibiliza)\p{L}*[^.;,]{0,80}) (?:primeiro|1 ?[º°o]?) dia (?:util )?(?:seguinte|subsequente|posterior|apos)\b/gu;
/** Troca o rodapé do diário por espaços, para as posições continuarem valendo. */
const withoutFooter = (folded: string) =>
	folded.replace(FOOTER, (match) => " ".repeat(match.length));

/** "considera-se publicado no primeiro dia útil seguinte": rodapé do diário, não prazo. */
function isPublicationNotice(
	{ ordinal, amounts }: Duration,
	{ before, after }: Context,
): boolean {
	if (!ordinal || amounts[0] !== 1) return false;
	return (
		/\bconsidera\p{L}*[^.;]{0,100}$/u.test(before) ||
		(/\b(?:publica|disponibiliza)\p{L}*[^.;,]{0,80}$/u.test(before) &&
			/^ (?:util )?(?:seguinte|subsequente|posterior|apos)\b/.test(after))
	);
}

const PAST =
	/\b(?:ha|havia|faz|fazem|ultim[oa]s)(?: (?:mais de|menos de|cerca de|pelo menos|quase|aproximadamente))? $/;
const LABOR_PERIOD =
	/\b(?:ferias|avisos? previos?|licenca|afastamento)(?: \p{L}+){0,2} de $/u;

/**
 * Pena, idade, tempo passado, jornada e hora do relógio. `sure` nunca é prazo; `maybe` uma pessoa
 * precisa ler.
 */
function isSomethingElse(
	text: string,
	{ start, unit, amounts }: Duration,
	{ before, after, hasTerm }: Context,
): "no" | "maybe" | "sure" {
	if (/^ ?-? ?multas?\b/.test(after)) return "sure";
	if (/^ de (?:reclusao|detencao|prisao|idade)\b/.test(after)) return "sure";
	if (hasTerm) {
		// "extratos dos últimos 3 meses, no prazo de 15 dias" tem o prazo depois; aqui ele vem antes.
		return unit === "months" && PAST.test(before) ? "sure" : "no";
	}
	if (/(?<!sob )\bpena\b[^.;]{0,40}$/.test(before)) return "maybe";
	if (PAST.test(before)) {
		return /^ (?:uteis |corridos )?(?:para|de prazo|restantes)\b/.test(after)
			? "no"
			: "sure";
	}
	if (/^ atras\b/.test(after)) return "sure";
	if (LABOR_PERIOD.test(before) && !/^ para\b/.test(after)) return "sure";
	if (unit !== "hours") return "no";
	if (/^ ?\d/.test(after)) return "maybe";
	if (
		/^ (?:extra(?:s|ordinarias?)?|semanais|diarias?|mensais|por (?:dia|semana)|de (?:intervalo|descanso|almoco|trabalho|jornada))\b/.test(
			after,
		)
	) {
		return "sure";
	}
	// "às 14h", "das 8h", "até às 18h". "em até 48 horas" é prazo; "as 48 horas", sem crase, também.
	const clock = /\b(as|das) $/.exec(before);
	const [hour = 0] = amounts;
	if (
		clock === null ||
		hour > 24 ||
		(clock[1] === "as" && hour === 24 && !/[àá]/i.test(text.charAt(start - 3)))
	) {
		return "no";
	}
	// "entregue até às 18h" ainda é ordem para cumprir.
	return /\bate (?:as|das) $/.test(before) ? "maybe" : "sure";
}

const BACKWARDS_AFTER =
	/^[^\p{L}\d]*(?:(?:uteis|corridos),? )?(?:antes|anterior(?:es)?|de antecedencia|previos|que anteced|precedentes)\b/u;
const BACKWARDS_BEFORE =
	/\bantecedencia(?: minima| maxima)?(?: de)?(?: ate| pelo menos)? $/;
/** Quem recebe a ordem: um número sozinho ao lado é prazo de alguém. */
const PARTY =
	"(?:autor(?:a|es|as)?|reus?|re|mp[eft]?|ministerio|fazenda|municipio|estado|uniao|inss|defensoria|partes?|exequentes?|executad[oa]s?|embargantes?|embargad[oa]s?|apelantes?|apelad[oa]s?|agravantes?|agravad[oa]s?|recorrentes?|recorrid[oa]s?|reclamantes?|reclamad[oa]s?|requerentes?|requerid[oa]s?|impetrantes?|impetrad[oa]s?|impugnantes?|impugnad[oa]s?|credor(?:a|es|as)?|devedor(?:a|es|as)?|perit[oa]s?|inventariantes?|herdeir[oa]s?|litisconsortes?|denunciad[oa]s?|curador(?:a|es)?|demandantes?|demandad[oa]s?|assistentes?|promovid[oa]s?|promoventes?|consignantes?)";
/** "Concedo ao autor mais 5 dias", "vista às partes por 5 dias": o juiz deu o prazo sem dizer "prazo". */
const GRANT = new RegExp(
	String.raw`\b(?:concedo|defiro|fixo|assino|faculto|abro)(?:(?:,? )(?:a[os]?|os?|de|mais|outros|novos|ultimos|derradeiros|improrrogaveis|contraria|${PARTY}))*,? $`,
);
const VIEW =
	/\b(?:vista|manifest\p{L}*)\b[^.;]{0,80}\b(?:por|pelo periodo de)(?: mais)? $/u;
const REDUCED =
	/\breduzid[oa]s?\b|\breducao\b|\b(?:pela|a|de) metade\b|\bum terco\b/;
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
	const reduced = REDUCED.test(context.region);
	const doubtful =
		reduced ||
		SUSPENSION.test(before) ||
		!(
			hasTerm ||
			PREPOSITION.test(before) ||
			SAYS_COUNTING.test(after) ||
			GRANT.test(before) ||
			VIEW.test(before)
		);
	const warnings = [...duration.warnings.map((text) => `${text} (${quote})`)];
	if (reduced) {
		warnings.push(
			"O texto fala em prazo reduzido, e a data NÃO foi reduzida. O prazo pode vencer antes.",
		);
	} else if (doubtful) {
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
		if (!hasTerm && !PREPOSITION.test(before)) {
			return /ano/.test(fold(quote)) ? [] : [quote];
		}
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
/** "valor atualizado até 31/01", "contrato válido até 10/02" */
const PERIOD_END =
	/\b(?:atualiz|corrig|valid|vigen|period|apurad|calcul|devid|vencid|compreend|laborad|trabalhad|desde)\p{L}*[^.;]{0,60}$/u;
const NEAR_TERM = /\b(?:prazos?|ate)\b[^;]{0,140}$/;
const EVENT_DATE = /\b(?:antes|anterior(?:es)?|antecedencia)\b[^;]{0,100}$/;
const DATE_OF_RECORD =
	/\b(?:publica[dc]|disponibiliza[dc]|assinad|juntad|proferid|prolatad|distribui[dc]|protocol(?:ad|o\b)|nascid|devolvid|recebid|realizad|ocorrid|expedid|efetuad|certificad|ajuizad|interpost|apresentad|firmad|celebrad|emitid|datad)\p{L}*[^.;]{0,30}$/u;
/** "deverão ser juntados", "a ser publicado" */
const STILL_TO_DO = /\b(?:ser(?:a|ao|em)?|dev\p{L}*)\b[^.;]{0,40}$/u;
const PUBLICATION = /\b(?:publica|disponibiliza)[dc]\p{L}*[^.;]{0,15}$/u;
const SIGNATURE = /\p{L}, (?:em |aos )?$/u;

/** Data de algo que já aconteceu, ou do próprio diário. Data futura nunca entra aqui. */
function isRecordDate(
	folded: string,
	date: WrittenDate,
	reference: CivilDate,
): boolean {
	const before = beforeOf(folded, date);
	if (date.date > reference) {
		// "Publicado em 02/03": a publicação sai poucos dias depois da disponibilização.
		return (
			date.date <= addDays(reference, 7) &&
			PUBLICATION.test(before) &&
			!STILL_TO_DO.test(before)
		);
	}
	if (date.date < reference && !date.guessedYear) return true;
	return (
		SIGNATURE.test(before) ||
		(DATE_OF_RECORD.test(before) && !STILL_TO_DO.test(before))
	);
}

/** As duas listas estão em ordem, então basta percorrer uma vez. */
function markDates(tokens: Token[], dates: readonly WrittenDate[]): void {
	let at = 0;
	for (const token of tokens) {
		while ((dates[at]?.end ?? Number.POSITIVE_INFINITY) <= token.start) at++;
		const date = dates[at];
		if (date && token.end > date.start) token.used = true;
	}
}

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
	/\bprazos? (?:lega(?:l|is)|regimenta(?:l|is)|recursa(?:l|is))\b|\bprazo (?:da|de|previsto (?:em|na)) lei\b/g;
const IMMEDIATE = new RegExp(
	[
		String.raw`\bimediat[oa](?:mente)?\b|\bincontinenti\b|\burgente(?:s|mente)?\b|\bsem demora\b|\bbrevidade\b`,
		// "tutela de urgência" é nome de pedido, não ordem.
		String.raw`(?<!\b(?:tutelas?|medidas?|liminar(?:es)?|antecipacao|pedidos?|provimentos?|requisitos?)\b[^.;]{0,40})\burgencia\b`,
		String.raw`\b(?:ate|antes) (?:d?[ao] )?(?:data d[ao] )?(?:audiencia|pericia|sessao|vespera|julgamento)\b`,
		// Datas ditas sem número: "até sexta-feira", "amanhã", "no dia útil seguinte", "até o fim do mês"
		String.raw`\bhoje\b|\bamanha\b|\bdia (?:util )?(?:seguinte|subsequente|anterior)\b|\btodo dia\b|\bmensalmente\b`,
		String.raw`\b(?:segunda|terca|quarta|quinta|sexta)-? ?feira\b`,
		String.raw`\b(?:fim|final|termino) (?:d[ao]|dest[ae]|deste) (?:corrente )?(?:mes|semana|ano|quinzena|expediente|dia)\b`,
		String.raw`\b(?:proxim[ao]|mesm[ao]) (?:mes|semana|dia)\b`,
	].join("|"),
);

/** O prazo está em outro lugar: na lei, em outra decisão. */
const ELSEWHERE =
	/\b(?:arts?|artigos?|fixad|concedid|assinalad|assinad|estabelecid|previst|anterior|deferid|marcad|estipulad|determinad|constante|indicad|mencionad|lei\b|despacho|decisao|sentenca|edital|remanescente|restante|razoavel|devolvid|legal)/;
const ABBREVIATION =
	/\b(?:arts?|fls?|inc|al|n|sr|sra|dr|dra|exmo|exma|v|s|sa|proc|cf|pag|p|ex|obs|adv)$/;

/** O trecho entre "prazo" e o número diz que um é do outro? */
function isTied(gap: string): boolean {
	if (gap.length > 170 || endsSentence(gap)) return false;
	const tied = /(?:\bde(?: ate)?|[:(-]) ?$/.test(gap);
	return ELSEWHERE.test(gap)
		? tied && gap.length <= 60
		: tied || gap.length <= 35;
}

function endsSentence(part: string): boolean {
	for (const { 0: mark, index } of part.matchAll(/[.;](?= )/g)) {
		if (mark === ";" || !ABBREVIATION.test(part.slice(0, index))) return true;
	}
	return false;
}

/** "prazo" sem número que seja dele, como "no prazo fixado na decisão". `found` está em ordem. */
function hasLoneTerm(
	folded: string,
	found: readonly { start: number; end: number }[],
	legal: number | undefined,
): boolean {
	let at = 0;
	for (const mention of folded.matchAll(/\bprazos?\b/g)) {
		const { index } = mention;
		const end = index + mention[0].length;
		const before = folded.slice(Math.max(0, index - 40), index);
		if (
			/\b(?:decorr|transcorr|find|escoad|esgotad|expirad|decurso|suspens)\p{L}*[^.;]{0,20}$/u.test(
				before,
			) ||
			/^ processua/.test(folded.slice(end, end + 12)) ||
			/\b(?:mesmo|referido|aludido|citado|est[ea]|ess[ea]|tal) $/.test(
				before,
			) ||
			legal === index
		) {
			continue;
		}
		while ((found[at]?.start ?? Number.POSITIVE_INFINITY) < index) at++;
		const next = found[at];
		const gap = next && folded.slice(end, Math.min(next.start, end + 200));
		if (gap !== undefined && !/\bprazos?\b/.test(gap) && isTied(gap)) continue;
		// "15 dias, prazo este que corre em dobro"
		const previous = found[at - 1];
		const tail = folded.slice(end, end + 30).split(/[.;,]/)[0] ?? "";
		if (
			previous &&
			index - previous.end < 40 &&
			!/[.;] /.test(folded.slice(previous.end, index)) &&
			!ELSEWHERE.test(tail)
		) {
			continue;
		}
		return true;
	}
	return false;
}

const ORDER =
	/\b(?:regularize|recolha|comprove|junte|apresente|emende|esclareca|informe|indique|especifique|providencie|deposite|pague|efetue|manifeste|diga|cumpra|retifique|complemente|traga|promova|restitua|devolva|entregue|exiba|preste|arrole|compareca|atualize|requeira)m?\b(?<!cumpram?(?=-se))|\bdevera(?:o)? \p{L}{3,}r\b|\bpara (?:regularizar|recolher|comprovar|juntar|apresentar|emendar|esclarecer|informar|indicar|especificar|providenciar|depositar|pagar|manifestar|cumprir|retificar|promover|devolver|entregar)\b/u;

/** Primeira frase com uma ordem e sem prazo dela, como "Regularize a representação". */
function openOrder(
	text: string,
	folded: string,
	found: readonly { start: number; end: number }[],
): string | null {
	let start = 0;
	let at = 0;
	/** "No prazo de 5 dias: a) junte; b) comprove": o prazo vale para a lista toda. */
	let listed = false;
	for (const mark of folded.matchAll(/[.;](?= |$)|$/g)) {
		const end = mark.index;
		const sentence = folded.slice(start, end);
		if (mark[0] === "." && ABBREVIATION.test(sentence.slice(-6))) continue;
		while ((found[at]?.end ?? Number.POSITIVE_INFINITY) <= start) at++;
		const own = found[at];
		const hasOwn = own !== undefined && own.start < end;
		if (hasOwn && sentence.slice(own.end - start).includes(":")) listed = true;
		if (
			!hasOwn &&
			!listed &&
			ORDER.test(sentence) &&
			!/\bprazos?\b/.test(sentence) &&
			!/^[.;]? ?(?:prazo|no prazo|em\b|\d)/.test(folded.slice(end, end + 12))
		) {
			return clip(text, start, Math.min(end, start + 160)).trim();
		}
		if (mark[0] === ".") listed = false;
		start = end + 1;
	}
	return null;
}

const NEAR_AFTER = /^(?:dias?|horas?|h|semanas?|uteis|corridos)$/;
/** O que pode ficar entre "em" e o número: "em, no máximo, até 5". */
const BETWEEN =
	/^(?:dias?|ate|n?os?|as?|maximo|minimo|de|,|\(|cerca|mais|menos|proximos|apenas|somente|dentro|em)$/;
const COUNTED =
	/^(?:parcelas?|prestacoes|vezes|cotas|vias|laudas|volumes|documentos|testemunhas|reais|salarios?|contracheques|paginas)$/;
const NOT_A_NUMBER_BEFORE =
	/^(?:em|os|as|de|d[oa]s|n[oa]s|a[oa]s|por|para|so|somente|apenas|todos|outros|demais|e|ou|sao|serao|nao|considerando|contados|computados|contar|contando|quantos|\(|,|:|-|")$/;
const PARTY_WORD = new RegExp(`^${PARTY}$`);
const PARTY_GAP =
	/^(?:\(|\)|:|,|-|=|publica|d[oa]s?|a[os]?|para|pel[oa]s?|parte|partes)$/;

/** Números soltos perto de "prazo", "em", "dias" ou da parte, e "dias" sem número (texto mal lido). */
function looseNumbers(tokens: readonly Token[], text: string): string[] {
	const found: string[] = [];
	const word = (at: number) => tokens[at]?.word ?? "";
	const near = (at: number, step: 1 | -1, target: RegExp, gap: RegExp) => {
		for (let next = at + step; Math.abs(next - at) <= 4; next += step) {
			if (target.test(word(next))) return true;
			if (!gap.test(word(next))) return false;
		}
		return false;
	};
	for (let at = 0; at < tokens.length; at++) {
		const token = tokens[at];
		if (!token || token.used) continue;
		const quote = () =>
			text
				.slice(
					tokens[Math.max(0, at - 2)]?.start,
					tokens[Math.min(tokens.length - 1, at + 2)]?.end,
				)
				.slice(0, 80);
		if (/^(?:dias|horas)$/.test(token.word)) {
			const counting = /^(?:uteis|corridos|continuos)$/.test(word(at + 1));
			const plain = NOT_A_NUMBER_BEFORE.test(word(at - 1));
			const labor = /^(?:extras?|extraordinarias|trabalhad[oa]s)$/.test(
				word(at + 1),
			);
			// "em quinse dias úteis": a palavra antes devia ser um número.
			if (
				!labor &&
				!(plain && (counting || /^(?:os|as|todos)$/.test(word(at - 1))))
			)
				found.push(quote());
			continue;
		}
		const isDigits = /^\d/.test(token.word);
		// "um", "uma" e "dois" quase sempre são artigo ou quantidade de coisas.
		if (/^(?:uma?|dois|duas)$/.test(token.word)) continue;
		const quantity = readQuantity(tokens, at);
		if (!isDigits && !quantity) continue;
		// "no dia 5", sem o mês
		if (word(at - 1) === "dia" && quantity) {
			found.push(quote());
			continue;
		}
		if (/^(?:segundo|quarto)$/.test(token.word)) continue;
		if (COUNTED.test(word(at + 1))) continue;
		const isYear = /^(?:19|20)\d\d$/.test(token.word);
		const isCode = isDigits && !/^\d{1,4}$/.test(token.word);
		const nearUnit = [1, 2, 3, 4].some((step) =>
			NEAR_AFTER.test(word(at + step)),
		);
		const nearTerm =
			near(at, -1, /^(?:em|ate|dentro)$/, BETWEEN) ||
			[1, 2, 3, 4, 5, 6].some((step) => /^prazos?$/.test(word(at - step)));
		// "Para o réu: 5." e "15 dias (autor) e 5 (réu)"
		const nearParty =
			!quantity?.ordinal &&
			(near(at, -1, PARTY_WORD, PARTY_GAP) ||
				near((quantity?.next ?? at + 1) - 1, 1, PARTY_WORD, PARTY_GAP));
		if (
			isCode
				? NEAR_AFTER.test(word(at + 1))
				: !isYear &&
					(nearUnit || nearTerm || nearParty || endsAnAct(text, token))
		) {
			if (isReference(tokens, at)) continue;
			found.push(quote());
		}
	}
	return found;
}

/** "Manifeste-se, 05." ou "sendo os 5 primeiros para o autor": número sem unidade que ainda é prazo. */
function endsAnAct(text: string, { start, end }: Token): boolean {
	const after = fold(text.slice(end, end + 50)).replace(/^\s*\([^)]*\)/, "");
	if (
		/^\s*(?:primeir|ultim|restant)[oa]s(?: dias| para| d[oa]s?| a[os]s?|[,.;]|$)/.test(
			after,
		)
	)
		return true;
	if (!/^\s*(?:[.;,]|$)/.test(after)) return false;
	const clause = fold(text.slice(Math.max(0, start - 60), start))
		.split(/[.;]/)
		.at(-1);
	return firstAct(clause ?? "") !== null;
}

// --- Matéria penal ----------------------------------------------------------------------------

/** Engano aqui só adianta a data, e a outra aparece ao lado. "execução" sozinha é cível. */
const CRIMINAL = new RegExp(
	[
		String.raw`\b(?:crim(?:e|es|inal|inais|inoso|inosa)|jecrim|cpp)\b`,
		String.raw`(?<!\bclausula )(?<!\bclausulas )\bpena(?:l|is)\b`,
		String.raw`\bpres[oa]s?\b|\bprisao\b(?! (?:civil|do (?:devedor|executado|alimentante)))|\bcustodiad[oa]s?\b|\baudiencia de custodia\b`,
		String.raw`\bmaria da penha\b|\bviolencia (?:domestica|contra a mulher)\b|\bmedidas? protetivas?\b`,
		String.raw`\b(?:11\.?340|11\.?343|7\.?210)\b`,
		String.raw`\btribunal do juri\b|\bpronunciad[oa]s?\b(?!,? (?:de oficio )?(?:a |as )?(?:prescric|decadenc|nulidade|preclus))|\bsentenca de pronuncia\b`,
		String.raw`\binfancia e (?:d?a )?juventude\b|\bat[oa]s? infraciona(?:l|is)\b|\bsocioeducativ|\bmenor infrator\b`,
		String.raw`\bdenuncia\b(?! (?:(?:d[oa]s?|de) (?:contrat|locac|acord|convenc|tratad|convenio|lide)|a lide|vazia|cheia|imotivada))|\bdenunciad[oa]s?\b(?! (?:a|da|na) lide)|\bacusad[oa]s?\b(?! de (?:falha|erro|negligencia|descumpr|omissao|inadimpl|ma ))|\bacusacao\b|\bqueixa-crime\b`,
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
	[/\bcontest(?:e|em|ar|acao)\b|\bapresentar? defesa/, "Contestação"],
	[/\bembargos/, "Embargos"],
	[/\balegacoes finais|\bmemoriais|\brazoes finais/, "Alegações finais"],
	[/\bcontraminuta/, "Contraminuta"],
	[/\bimpugna/, "Impugnação"],
	[/\breplica/, "Réplica"],
	[/\bemend(?:a|e|em|ar)\b/, "Emenda à inicial"],
	[
		/\brecorr(?:a|am|er)\b|\brecurso|\bapel(?:e|em|ar|acao)\b|\bagravo/,
		"Recurso",
	],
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
