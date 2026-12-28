import { courtCode } from "@rito/contracts";

const STATES = [
	"AC",
	"AL",
	"AP",
	"AM",
	"BA",
	"CE",
	"DFT",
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

/** Tribunal pelo segmento e código do número CNJ (posições J e TR). */
export function courtFromCnj(cnj: string): string | null {
	const segment = cnj[13];
	const region = Number(cnj.slice(14, 16));
	const state = STATES[region - 1];
	switch (segment) {
		case "3":
			return "STJ";
		case "4":
			return region >= 1 && region <= 6 ? `TRF${region}` : null;
		case "5":
			if (region === 0) return "TST";
			return region <= 24 ? `TRT${region}` : null;
		case "8":
			return state ? `TJ${state}` : null;
		default:
			return null;
	}
}

/** Sigla no formato do Rito. O tribunal pode mandar `TRE-MG` ou nome de sistema (`PJeCor`). */
export function toCourtCode(value: string, cnj: string | null): string | null {
	const code = courtCode.safeParse(
		value.toUpperCase().replace(/[^A-Z\d]/g, ""),
	);
	if (code.success) return code.data;
	return cnj ? courtFromCnj(cnj) : null;
}

const DATAJUD_INDEX =
	/^(tst|tse|stj|stm|trf[1-6]|trt([1-9]|1\d|2[0-4])|tjdft|tjm(mg|rs|sp)|tj[a-z]{2})$/;

/** Nome do índice na API do DataJud, ou `null` se o tribunal não está nela (STF, por exemplo). */
export function datajudIndex(court: string): string | null {
	const code = court.toLowerCase();
	if (/^tre[a-z]{2}$/.test(code)) return `tre-${code.slice(3)}`;
	return DATAJUD_INDEX.test(code) ? code : null;
}
