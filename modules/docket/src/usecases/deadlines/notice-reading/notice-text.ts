import { addDays, type CivilDate, civilDate } from "@rito/module-kit";

/** Limpeza e números do texto de uma publicação. Não decide o que é prazo. */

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

export function cleanText(raw: string): string {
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
		.replace(/[\u2010-\u2015\u2212]/g, "-")
		.replace(/[\s\p{Cc}]+/gu, " ")
		.trim();
}

function decode(code: number): string {
	return code > 31 && code <= 0x10ffff ? String.fromCodePoint(code) : " ";
}

// --- Palavras ---------------------------------------------------------------------------------

export interface Token {
	/** Minúsculo e sem acento. */
	word: string;
	start: number;
	end: number;
	/** Já virou prazo, data ou foi reconhecido como outra coisa. */
	used: boolean;
}

/**
 * Identificador de documento do PJe, como "a1b2c3d". Fica inteiro: o fim dele pareceria "3 d" (3 dias), e
 * quase toda publicação da Justiça do Trabalho traz um.
 */
const DOCUMENT_ID = String.raw`(?<![\p{L}\d])(?=[a-f]*\d)(?=\d*[a-f])[a-f\d]{7,64}(?![\p{L}\d])`;
/** "cincodias": número por extenso colado na unidade. */
const GLUED_NUMBER = String.raw`(?:um|uma|dois|duas|tres|quatro|cinco|seis|sete|oito|nove|dez|quinze|vinte|trinta|sessenta|noventa)(?=(?:dias?|horas?)(?!\p{L}))`;
const TOKEN = new RegExp(
	String.raw`${DOCUMENT_ID}|(?<!\p{L})${GLUED_NUMBER}|\d+(?:[.,:/-]\d+)*|\p{L}+|[^\s\p{L}\d]`,
	"gu",
);

/** Colchete vale como parêntese. O tamanho do texto não muda. */
export function tokenize(folded: string): Token[] {
	return [...folded.matchAll(TOKEN)].map((match) => ({
		word:
			match[0] === "[" || match[0] === "{"
				? "("
				: match[0] === "]" || match[0] === "}"
					? ")"
					: match[0],
		start: match.index,
		end: match.index + match[0].length,
		used: false,
	}));
}

// --- Números ----------------------------------------------------------------------------------

const UNITS: Record<string, number> = {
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
};
const TEENS: Record<string, number> = {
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
};
const TENS: Record<string, number> = {
	vinte: 20,
	trinta: 30,
	quarenta: 40,
	cinquenta: 50,
	sessenta: 60,
	setenta: 70,
	oitenta: 80,
	noventa: 90,
};
const HUNDREDS: Record<string, number> = {
	cem: 100,
	cento: 100,
	duzentos: 200,
	duzentas: 200,
	trezentos: 300,
	trezentas: 300,
};
const ORDINALS: Record<string, number> = {
	primeiro: 1,
	segundo: 2,
	terceiro: 3,
	quarto: 4,
	quinto: 5,
	sexto: 6,
	setimo: 7,
	oitavo: 8,
	nono: 9,
	decimo: 10,
};

export interface Quantity {
	/** Mais de um quando os números vêm colados, como "5/10". */
	values: number[];
	/** Posição do que vem depois do número. */
	next: number;
	ordinal: boolean;
}

/**
 * Número a partir de `at`, em algarismo ou por extenso. Só junta o que é um número só: "vinte e cinco"
 * é 25, mas "cinco e dez" são dois prazos.
 */
export function readQuantity(
	tokens: readonly Token[],
	at: number,
): Quantity | null {
	const token = tokens[at];
	if (!token || token.used) return null;
	const { word } = token;
	if (/^\d/.test(word)) {
		const after = tokens[at + 1];
		const ordinal =
			after !== undefined &&
			(after.word === "º" ||
				after.word === "°" ||
				(after.word === "o" && after.start === token.end));
		const next = ordinal ? at + 2 : at + 1;
		if (/^\d{1,4}$/.test(word)) {
			return { values: [Number(word)], next, ordinal };
		}
		if (/^\d{1,3}(?:\.\d{3})+$/.test(word)) {
			return { values: [Number(word.replaceAll(".", ""))], next, ordinal };
		}
		if (/^\d{1,3}(?:[,/-]\d{1,3})+$/.test(word)) {
			return { values: word.split(/[,/-]/).map(Number), next, ordinal };
		}
		return null;
	}
	const ordinal = ORDINALS[word];
	if (ordinal !== undefined) {
		return { values: [ordinal], next: at + 1, ordinal: true };
	}

	let total = 0;
	let next = at;
	// Centena, dezena e unidade, nesta ordem e cada uma no máximo uma vez.
	const scales = [HUNDREDS, { ...TENS, ...TEENS }, UNITS];
	let scale = 0;
	for (;;) {
		const current = tokens[next]?.word ?? "";
		const found = scales.findIndex(
			(values, index) => index >= scale && Object.hasOwn(values, current),
		);
		if (found < 0) break;
		total += scales[found]?.[current] ?? 0;
		next++;
		// "quinze" fecha o número; "vinte" ainda aceita a unidade.
		scale = Object.hasOwn(TEENS, current) ? 3 : found + 1;
		const joined = tokens[next]?.word === "e" ? tokens[next + 1]?.word : "";
		const continues =
			joined &&
			scales.slice(scale).some((values) => Object.hasOwn(values, joined));
		if (!continues) break;
		next++;
	}
	return next === at ? null : { values: [total], next, ordinal: false };
}

// --- Datas ------------------------------------------------------------------------------------

const MONTHS = [
	"janeiro",
	"fevereiro",
	"marco",
	"abril",
	"maio",
	"junho",
	"julho",
	"agosto",
	"setembro",
	"outubro",
	"novembro",
	"dezembro",
];
const DAY_WORD = Object.keys({ ...UNITS, ...TEENS, ...TENS, primeiro: 1 }).join(
	"|",
);
const NUMERIC_DATE =
	/(?<![\d/.,-])(\d{1,2})( ?[/.-] ?)(\d{1,2})(?:\2(\d{4}|\d{2}))?(?!\d|[/.,-]\d|%)/g;
const ISO_DATE = /(?<![\d/.-])(\d{4})-(\d{2})-(\d{2})(?!\d|[/.-]\d)/g;
const WRITTEN_DATE = new RegExp(
	`(?<![\\p{L}\\d])(\\d{1,2}|(?:${DAY_WORD})(?: e (?:${DAY_WORD}))?)(?: ?[ºo°])?(?: ?\\([^()]{1,30}\\))? (?:dias? )?(?:do mes )?de (${MONTHS.join("|")})(?:(?: de| do ano de|,)? ?(\\d{4}))?(?!\\d)`,
	"gu",
);

export interface WrittenDate {
	date: CivilDate;
	start: number;
	end: number;
	/** O texto não diz o ano. */
	guessedYear: boolean;
}

/** "até 26/02" publicado em março é erro ou urgência deste ano, não prazo para o ano que vem. */
export const RECENT_DAYS = 120;
const DATE_WORD =
	/\b(?:ate|dia|em|data|audiencia|pericia|sessao|leilao|hasta|praca|julgamento|pauta|designad[oa]s?|marcad[oa]s?|para|venc\p{L}*|limite|final|fatal|prazo)[ :,-]+$/u;
const CLOCK_AFTER = /^ ?(?:-|,|as|a partir das)* ?\d{1,2} ?(?::\d|h)/;

/** Datas escritas no texto. Sem ano, usa a que acabou de passar ou a próxima. */
export function readDates(folded: string, reference: CivilDate): WrittenDate[] {
	const found: WrittenDate[] = [];
	const oldest = addDays(reference, -RECENT_DAYS);
	const add = (
		match: RegExpExecArray,
		day: number,
		month: number,
		year: string | undefined,
	) => {
		const build = (value: number) =>
			`${value}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
		const base = Number(reference.slice(0, 4));
		const years = year
			? [Number(year.length === 2 ? `20${year}` : year)]
			: [base - 1, base, base + 1];
		const date = years
			.map(build)
			.find(
				(value) =>
					civilDate.safeParse(value).success && (year || value >= oldest),
			);
		if (!date) return;
		found.push({
			date,
			start: match.index,
			end: match.index + match[0].length,
			guessedYear: !year,
		});
	};
	for (const match of folded.matchAll(NUMERIC_DATE)) {
		const [, day, separator = "", month, year] = match;
		// Sem ano, só "10/03" depois de palavra de data; "5/10 dias" são dois prazos.
		if (!year) {
			const before = folded.slice(Math.max(0, match.index - 16), match.index);
			const end = match.index + match[0].length;
			const after = folded.slice(end, end + 24);
			if (!separator.includes("/")) continue;
			if (!DATE_WORD.test(before) && !CLOCK_AFTER.test(after)) continue;
			if (/^ ?(?:dia|hora|h\b)/.test(after)) continue;
		}
		add(match, Number(day), Number(month), year);
	}
	for (const match of folded.matchAll(ISO_DATE)) {
		const [, year, month, day] = match;
		add(match, Number(day), Number(month), year);
	}
	for (const match of folded.matchAll(WRITTEN_DATE)) {
		const [, day = "", month = "", year] = match;
		const number = readQuantity(tokenize(day), 0)?.values[0] ?? 0;
		add(match, number, MONTHS.indexOf(month) + 1, year);
	}
	return found.sort((a, b) => a.start - b.start);
}
