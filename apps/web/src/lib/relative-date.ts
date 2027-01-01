import { addDays } from "@rito/ui/lib/civil-date";
import { formatCivilDate, formatTime, todayInOffice } from "./format.ts";

const weekday = new Intl.DateTimeFormat("pt-BR", {
	timeZone: "UTC",
	weekday: "long",
});

/** Dias de calendário entre duas datas civis. Negativo se `to` já passou. */
export function daysBetween(from: string, to: string): number {
	return Math.round(
		(Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) /
			86_400_000,
	);
}

/** `segunda, 04/01/2027`. O dia da semana é o que mais ajuda a perceber uma data errada. */
export function formatDayWithWeekday(date: string): string {
	const name = weekday
		.format(new Date(`${date}T00:00:00Z`))
		.replace("-feira", "");
	return `${name}, ${formatCivilDate(date)}`;
}

/** Quanto falta para um prazo: `venceu há 2 dias`, `vence hoje`, `vence em 8 dias`. */
export function describeDue(dueOn: string, today: string): string {
	const days = daysBetween(today, dueOn);
	if (days === 0) return "vence hoje";
	if (days === 1) return "vence amanhã";
	if (days === -1) return "venceu ontem";
	return days > 0 ? `vence em ${days} dias` : `venceu há ${-days} dias`;
}

/** Instante perto de agora: `hoje às 14:30`, `ontem às 09:00`, `em 12/12/2026 às 09:00`. */
export function describeInstant(iso: string, now: Date = new Date()): string {
	const day = todayInOffice(new Date(iso));
	const today = todayInOffice(now);
	const time = formatTime(iso);
	if (day === today) return `hoje às ${time}`;
	if (day === addDays(today, -1)) return `ontem às ${time}`;
	return `em ${formatCivilDate(day)} às ${time}`;
}
