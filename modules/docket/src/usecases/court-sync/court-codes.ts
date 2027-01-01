import { courtCode } from "@rito/contracts";

const STATES = [
	"AC",
	"AL",
	"AP",
	"AM",
	"BA",
	"CE",
	"DF",
	"ES",
	"GO",
	"MA",
	"MT",
	"MS",
	"MG",
	"PA",
	"PB",
	"PR",
	"PE",
	"PI",
	"RJ",
	"RN",
	"RS",
	"RO",
	"RR",
	"SC",
	"SE",
	"SP",
	"TO",
];

const MILITARY: Record<number, string> = {
	13: "TJMMG",
	21: "TJMRS",
	26: "TJMSP",
};

/** Tribunal pelo segmento e código do número CNJ (posições J e TR). Mesma tabela do módulo de casos. */
export function courtFromCnj(cnj: string): string | null {
	const court = Number(cnj.slice(14, 16));
	const state = STATES[court - 1];
	const only = (code: string) => (court === 0 ? code : null);
	switch (cnj[13]) {
		case "1":
			return only("STF");
		case "2":
			return only("CNJ");
		case "3":
			return only("STJ");
		case "4":
			if (court === 90) return "CJF";
			return court >= 1 && court <= 6 ? `TRF${court}` : null;
		case "5":
			if (court === 0) return "TST";
			if (court === 90) return "CSJT";
			return court <= 24 ? `TRT${court}` : null;
		case "6":
			if (court === 0) return "TSE";
			return state ? `TRE${state}` : null;
		case "7":
			return court <= 12 ? "STM" : null;
		case "8":
			if (state === "DF") return "TJDFT";
			return state ? `TJ${state}` : null;
		case "9":
			return MILITARY[court] ?? null;
		default:
			return null;
	}
}

const KNOWN = new RegExp(
	`^(STF|STJ|STM|TST|TSE|CNJ|CJF|CSJT|TJDFT|TJM(MG|RS|SP)|TRF[1-6]|TRT([1-9]|1\\d|2[0-4])|TRE(${STATES.join("|")})|TJ(${STATES.filter((state) => state !== "DF").join("|")}))$`,
);
const ALIASES: Record<string, string> = { TJDF: "TJDFT", TREDFT: "TREDF" };

/**
 * Sigla igual à do módulo de casos: só letras e número, sem hífen nem zero à esquerda. O tribunal pode
 * mandar `TRE-MG`, `TRT-03` ou o nome do sistema (`PJeCor`, `SEEU`); neste último caso vale o número do processo.
 */
export function toCourtCode(value: string, cnj: string | null): string | null {
	const compact = value
		.toUpperCase()
		.replace(/[^A-Z\d]/g, "")
		.replace(/([A-Z])0+(\d)/, "$1$2");
	const code = ALIASES[compact] ?? compact;
	if (KNOWN.test(code)) return code;
	return (cnj && courtFromCnj(cnj)) || (courtCode.safeParse(code).data ?? null);
}

const DATAJUD_INDEX =
	/^(tst|tse|stj|stm|trf[1-6]|trt\d{1,2}|tjdft|tjm(mg|rs|sp)|tj[a-z]{2})$/;

/** Nome do índice na API do DataJud, ou `null` se o tribunal não está nela (STF, por exemplo). */
export function datajudIndex(court: string): string | null {
	const code = court.toLowerCase();
	if (code === "tredf") return "tre-dft";
	if (/^tre[a-z]{2}$/.test(code)) return `tre-${code.slice(3)}`;
	return DATAJUD_INDEX.test(code) ? code : null;
}
