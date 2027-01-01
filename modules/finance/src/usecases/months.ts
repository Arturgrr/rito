import { AppError, addDays, type CivilDate } from "@rito/module-kit";

/**
 * Mesmo dia, `months` depois. Se o mês não tem esse dia, usa o último: 31/01 vai para 28/02 e, contado
 * sempre da data original, volta a 31/03.
 */
export function addMonths(date: CivilDate, months: number): CivilDate {
	const [year = 0, month = 0, day = 0] = date.split("-").map(Number);
	const index = year * 12 + (month - 1) + months;
	const prefix = `${String(Math.floor(index / 12)).padStart(4, "0")}-${String((index % 12) + 1).padStart(2, "0")}`;
	return `${prefix}-${String(Math.min(day, lastDayOf(prefix))).padStart(2, "0")}`;
}

/** Primeiro e último dia de `AAAA-MM`. */
export function monthBounds(month: string): {
	first: CivilDate;
	last: CivilDate;
} {
	return {
		first: `${month}-01`,
		last: `${month}-${String(lastDayOf(month)).padStart(2, "0")}`,
	};
}

function lastDayOf(month: string): number {
	const [year = 0, number = 0] = month.split("-").map(Number);
	return new Date(Date.UTC(year, number, 0)).getUTCDate();
}

export function formatDate(date: CivilDate): string {
	return date.split("-").reverse().join("/");
}

/** Pega ano digitado errado (`2062` no lugar de `2026`), que sumiria dos relatórios sem aviso. */
export function assertPlausible(date: CivilDate, today: CivilDate): void {
	if (date >= addMonths(today, -120) && date <= addMonths(today, 120)) return;
	throw new AppError("invalid_input", `Confira a data ${formatDate(date)}.`);
}

export function assertPastOrToday(date: CivilDate, today: CivilDate): void {
	assertPlausible(date, today);
	if (date < addDays(today, 1)) return;
	throw new AppError("invalid_input", "A data não pode ser no futuro.");
}
