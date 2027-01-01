import {
	addDays,
	type CivilDate,
	OFFICE_TIME_ZONE,
	today,
	weekday,
} from "@rito/module-kit";

const WEEKDAYS = [
	"domingo",
	"segunda-feira",
	"terça-feira",
	"quarta-feira",
	"quinta-feira",
	"sexta-feira",
	"sábado",
];

export const shortDate = (date: CivilDate) =>
	date.split("-").reverse().join("/");

/** Sempre com a data completa: "amanhã" num e-mail atrasado enganaria. */
export function dateText(date: CivilDate): string {
	return `${shortDate(date)} (${WEEKDAYS[weekday(date)]})`;
}

const timeFormat = new Intl.DateTimeFormat("pt-BR", {
	timeZone: OFFICE_TIME_ZONE,
	hour: "2-digit",
	minute: "2-digit",
	hourCycle: "h23",
});

export const timeText = (instant: Date) => timeFormat.format(instant);

export const whenText = (startsAt: Date, allDay = false) =>
	allDay
		? dateText(today(startsAt))
		: `${dateText(today(startsAt))} às ${timeText(startsAt)}`;

const offsetFormat = new Intl.DateTimeFormat("en-US", {
	timeZone: OFFICE_TIME_ZONE,
	timeZoneName: "longOffset",
});

/** Primeiro instante depois do dia civil, em São Paulo. */
export function endOfDay(date: CivilDate): Date {
	const next = addDays(date, 1);
	const offset = offsetFormat
		.formatToParts(new Date(`${next}T03:00:00Z`))
		.find((part) => part.type === "timeZoneName")
		?.value.replace("GMT", "");
	return new Date(`${next}T00:00:00${offset || "Z"}`);
}

/** Título escrito por agente de IA: uma linha só, sem caractere invisível que mude a leitura. */
export const agentText = (value: string) =>
	value
		.replace(/[\s\p{C}]+/gu, " ")
		.trim()
		.slice(0, 200);

export const plural = (count: number, one: string, many: string) =>
	`${count} ${count === 1 ? one : many}`;

export function formatCnj(digits: string): string {
	return digits.replace(
		/^(\d{7})(\d{2})(\d{4})(\d)(\d{2})(\d{4})$/,
		"$1-$2.$3.$4.$5.$6",
	);
}
