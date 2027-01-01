import { AppError } from "@rito/module-kit";

/** Código TR da Justiça Estadual e da Eleitoral: 01 = Acre ... 27 = Tocantins (Resolução CNJ 65/2008). */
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

const STATE_MILITARY_COURTS: Record<number, string> = {
	13: "TJMMG",
	21: "TJMRS",
	26: "TJMSP",
};

export interface CnjNumber {
	/** 20 dígitos. */
	number: string;
	courtCode: string;
}

export const onlyDigits = (value: string) => value.replace(/\D/g, "");

export const formatCnj = (number: string) =>
	number.replace(
		/^(\d{7})(\d{2})(\d{4})(\d)(\d{2})(\d{4})$/,
		"$1-$2.$3.$4.$5.$6",
	);

/** Lê `NNNNNNN-DD.AAAA.J.TR.OOOO`, com ou sem pontuação, e descobre o tribunal pelo próprio número. */
export function parseCnjNumber(input: string): CnjNumber {
	const number = onlyDigits(input);
	const parts = /^(\d{7})(\d{2})(\d{4})(\d)(\d{2})(\d{4})$/.exec(number);
	if (!parts || /[^\d.\-\s]/.test(input)) {
		throw invalid("O número do processo precisa ter 20 dígitos.");
	}
	const [, sequence, digits, year, segment, court, origin] = parts;
	const rest = BigInt(`${sequence}${year}${segment}${court}${origin}00`) % 97n;
	if (String(98n - rest).padStart(2, "0") !== digits) {
		throw invalid(
			"Número de processo inválido: o dígito verificador não confere.",
		);
	}
	const courtCode = courtOf(Number(segment), Number(court));
	if (!courtCode) {
		throw invalid("Número de processo inválido: tribunal desconhecido.");
	}
	return { number, courtCode };
}

function courtOf(segment: number, court: number): string | undefined {
	const state = STATES[court - 1];
	switch (segment) {
		case 1:
			return court === 0 ? "STF" : undefined;
		case 2:
			return court === 0 ? "CNJ" : undefined;
		case 3:
			return court === 0 ? "STJ" : undefined;
		case 4:
			if (court === 90) return "CJF";
			return court >= 1 && court <= 6 ? `TRF${court}` : undefined;
		case 5:
			if (court === 0) return "TST";
			if (court === 90) return "CSJT";
			return court <= 24 ? `TRT${court}` : undefined;
		case 6:
			if (court === 0) return "TSE";
			return state && `TRE${state}`;
		case 7:
			// TR é a circunscrição da auditoria (01 a 12); o tribunal é sempre o STM.
			return court <= 12 ? "STM" : undefined;
		case 8:
			if (state === "DF") return "TJDFT";
			return state && `TJ${state}`;
		case 9:
			return STATE_MILITARY_COURTS[court];
		default:
			return undefined;
	}
}

function invalid(message: string): AppError {
	return new AppError("invalid_input", message, {
		fields: [{ path: "/cnjNumber", message }],
	});
}
