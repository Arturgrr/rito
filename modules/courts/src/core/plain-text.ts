const NAMED: Record<string, string> = {
	amp: "&",
	lt: "<",
	gt: ">",
	quot: '"',
	apos: "'",
	nbsp: " ",
	ensp: " ",
	emsp: " ",
	thinsp: " ",
	shy: "",
	zwj: "",
	zwnj: "",
	ndash: "–",
	mdash: "—",
	lsquo: "‘",
	rsquo: "’",
	sbquo: "‚",
	ldquo: "“",
	rdquo: "”",
	bdquo: "„",
	bull: "•",
	hellip: "…",
	euro: "€",
	trade: "™",
	OElig: "Œ",
	oelig: "œ",
	minus: "−",
	le: "≤",
	ge: "≥",
	ne: "≠",
};
// Entidades de U+00A1 a U+00FF, em ordem.
const LATIN1 =
	"iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute micro para middot cedil sup1 ordm raquo frac14 frac12 frac34 iquest Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml";
for (const [index, name] of LATIN1.split(" ").entries()) {
	NAMED[name] ??= String.fromCharCode(0xa1 + index);
}

function decodeEntities(text: string): string {
	return text.replace(
		/&(?:#(\d{1,7})|#[xX]([\da-fA-F]{1,6})|([a-zA-Z][a-zA-Z\d]{1,9}));/g,
		(whole, decimal, hex, name) => {
			if (name) return NAMED[name] ?? whole;
			const code = decimal
				? Number.parseInt(decimal, 10)
				: Number.parseInt(hex, 16);
			return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
		},
	);
}

/** O PostgreSQL recusa o caractere nulo e metades soltas de emoji; uma letra ruim perderia a publicação. */
export function storable(text: string): string {
	return text.replaceAll("\u0000", "").toWellFormed();
}

/**
 * Tira o HTML que os tribunais mandam no DJEN e deixa só texto. O resultado é sempre exibido como texto,
 * nunca como HTML. Só some o que tem cara de marcação: "valor < 10" continua inteiro.
 */
export function toPlainText(html: string): string {
	const text = html
		.replace(/<!--[\s\S]*?-->/g, " ")
		.replace(/<(script|style|title)\b[^<>]*>[\s\S]*?<\/\1\s*>/gi, " ")
		.replace(/<br\b[^<>]*>/gi, "\n")
		.replace(/<\/t[dh]\s*>/gi, " ")
		.replace(
			/<\/?(p|div|section|article|header|footer|table|tr|ul|ol|li|h[1-6]|blockquote)\b[^<>]*>/gi,
			"\n",
		)
		.replace(/<!?\/?[a-z][^<>]*>/gi, "");
	return storable(decodeEntities(text))
		.replace(/\r\n?/g, "\n")
		.replace(/[^\S\n]+/g, " ")
		.replace(/ ?\n ?/g, "\n")
		.replace(/\n{3,}/g, "\n\n")
		.trim();
}

/** Sem acento, maiúscula nem espaço repetido, para comparar. */
export function normalized(text: string): string {
	return text
		.normalize("NFD")
		.replace(/\p{M}/gu, "")
		.toLowerCase()
		.replace(/\s+/g, " ")
		.trim();
}

const CPF = /(?<!\d)\d{3}[. ]?\d{3}[. ]?\d{3}[- ]?\d{2}(?!\d)/g;
const CNPJ =
	/(?<![\dA-Z])(?:[\dA-Z]{2}\.[\dA-Z]{3}\.[\dA-Z]{3}\/[\dA-Z]{4}-\d{2}|\d{14})(?!\d)/g;

/** Agente de IA nunca recebe CPF ou CNPJ inteiro. */
export function maskDocuments(text: string): string {
	return text.replace(CNPJ, "[CNPJ oculto]").replace(CPF, "[CPF oculto]");
}
