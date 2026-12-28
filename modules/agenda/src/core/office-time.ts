import {
	AppError,
	addDays,
	type CivilDate,
	civilDate,
	OFFICE_TIME_ZONE,
	today,
} from "@rito/module-kit";

const offsetFormat = new Intl.DateTimeFormat("en-US", {
	timeZone: OFFICE_TIME_ZONE,
	timeZoneName: "longOffset",
});

/** Dia civil em São Paulo de um instante. */
export const officeDate = (instant: Date): CivilDate => today(instant);

function offsetOf(instant: Date): string {
	const name = offsetFormat
		.formatToParts(instant)
		.find((part) => part.type === "timeZoneName")?.value;
	return name?.replace("GMT", "") || "+00:00";
}

function offsetMs(instant: Date): number {
	const [hours = 0, minutes = 0] = offsetOf(instant)
		.slice(1)
		.split(":")
		.map(Number);
	const sign = offsetOf(instant).startsWith("-") ? -1 : 1;
	return sign * (hours * 60 + minutes) * 60_000;
}

/** Hora do relógio de São Paulo (`HH:MM`) para instante. */
export function officeInstant(date: CivilDate, time = "00:00"): Date {
	const asUtc = Date.parse(`${date}T${time}:00Z`);
	const guess = new Date(asUtc - offsetMs(new Date(asUtc)));
	if (officeIso(guess).startsWith(`${date}T${time}`)) return guess;
	// Só cai aqui na virada de um horário de verão, extinto em 2019 mas que pode voltar.
	const adjusted = new Date(asUtc - offsetMs(guess));
	return officeDate(adjusted) === date ? adjusted : guess;
}

/** ISO no relógio de São Paulo (`...-03:00`), para ninguém ler hora UTC como se fosse local. */
export function officeIso(instant: Date): string {
	const local = new Date(instant.getTime() + offsetMs(instant));
	return `${local.toISOString().slice(0, 19)}${offsetOf(instant)}`;
}

export interface Period {
	startsAt: Date;
	/** Exclusivo. */
	endsAt: Date;
}

/**
 * Aceita dia civil (o dia final entra inteiro, no fuso do escritório) ou instante ISO com fuso
 * (fim exclusivo).
 */
export function periodBetween(range: { from: string; to: string }): Period {
	const isDay = (value: string) => civilDate.safeParse(value).success;
	const startsAt = isDay(range.from)
		? officeInstant(range.from)
		: new Date(range.from);
	const endsAt = isDay(range.to)
		? officeInstant(addDays(range.to, 1))
		: new Date(range.to);
	if (!(endsAt > startsAt)) {
		throw new AppError(
			"invalid_input",
			"O fim do período precisa ser depois do início.",
		);
	}
	return { startsAt, endsAt };
}
