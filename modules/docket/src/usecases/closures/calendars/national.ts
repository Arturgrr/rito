import { addDays, type CivilDate } from "@rito/module-kit";

/**
 * Feriados nacionais fixados em lei federal, iguais em qualquer tribunal: Leis 662/1949, 6.802/1980 e
 * 14.759/2023. Carnaval, Semana Santa e Corpus Christi ficam fora de propósito: não são feriado
 * nacional por lei, e só contam quando o calendário do tribunal confirma.
 */
export function nationalHoliday(date: CivilDate): string | null {
	const monthDay = date.slice(5);
	if (monthDay === "11-20" && Number(date.slice(0, 4)) < 2024) return null;
	return FIXED[monthDay] ?? null;
}

const FIXED: Record<string, string> = {
	"01-01": "Confraternização Universal",
	"04-21": "Tiradentes",
	"05-01": "Dia do Trabalho",
	"09-07": "Independência do Brasil",
	"10-12": "Nossa Senhora Aparecida",
	"11-02": "Finados",
	"11-15": "Proclamação da República",
	"11-20": "Dia Nacional de Zumbi e da Consciência Negra",
	"12-25": "Natal",
};

/** Domingo de Páscoa (Meeus/Jones/Butcher). */
export function easter(year: number): CivilDate {
	const a = year % 19;
	const b = Math.floor(year / 100);
	const c = year % 100;
	const d = Math.floor(b / 4);
	const e = b % 4;
	const f = Math.floor((b + 8) / 25);
	const g = Math.floor((b - f + 1) / 3);
	const h = (19 * a + b - d - g + 15) % 30;
	const i = Math.floor(c / 4);
	const k = c % 4;
	const l = (32 + 2 * e + 2 * i - h - k) % 7;
	const m = Math.floor((a + 11 * h + 22 * l) / 451);
	const month = Math.floor((h + l - 7 * m + 114) / 31);
	const day = ((h + l - 7 * m + 114) % 31) + 1;
	return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/**
 * Dias em que os tribunais costumam fechar, mas que dependem do calendário de cada um. Sem o
 * calendário, contam como dia útil e aparecem no aviso para uma pessoa conferir.
 */
export function usualCourtClosure(date: CivilDate): string | null {
	const sunday = easter(Number(date.slice(0, 4)));
	const movable: Record<CivilDate, string> = {
		[addDays(sunday, -48)]: "segunda-feira de Carnaval",
		[addDays(sunday, -47)]: "terça-feira de Carnaval",
		[addDays(sunday, -46)]: "Quarta-feira de Cinzas",
		[addDays(sunday, -4)]: "quarta-feira da Semana Santa",
		[addDays(sunday, -3)]: "quinta-feira da Semana Santa",
		[addDays(sunday, -2)]: "Sexta-feira Santa",
		[addDays(sunday, 60)]: "Corpus Christi",
	};
	const monthDay = date.slice(5);
	if (movable[date]) return movable[date];
	if (monthDay === "08-11") return "Dia do Advogado";
	if (monthDay === "10-28") return "Dia do Servidor Público";
	if (monthDay === "11-01") return "Dia de Todos os Santos";
	if (monthDay === "12-08") return "Dia da Justiça";
	if (monthDay >= "12-20" || monthDay <= "01-06") return "recesso forense";
	return null;
}
