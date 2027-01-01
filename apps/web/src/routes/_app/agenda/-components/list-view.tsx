import { EmptyState } from "@rito/ui/components/states";
import { addDays } from "@rito/ui/lib/civil-date";
import { cn } from "@rito/ui/lib/utils";
import { CalendarIcon } from "lucide-react";
import { todayInOffice } from "@/lib/format.ts";
import { formatDayWithWeekday } from "@/lib/relative-date.ts";
import type { Appointment } from "../-queries.ts";
import { byDay } from "../-time.ts";
import { AppointmentRow } from "./appointment-row.tsx";

/** `Hoje, segunda, 28/12/2026`. */
export function dayTitle(day: string): string {
	const today = todayInOffice();
	const text = formatDayWithWeekday(day);
	if (day === today) return `Hoje, ${text}`;
	if (day === addDays(today, 1)) return `Amanhã, ${text}`;
	return text.charAt(0).toUpperCase() + text.slice(1);
}

export function DayList({
	day,
	items,
	className,
}: {
	day: string;
	items: readonly Appointment[];
	className?: string;
}) {
	return (
		<section className={cn("space-y-2", className)}>
			<h2
				className={cn(
					"text-lg font-semibold",
					day === todayInOffice() && "text-primary",
				)}
			>
				{dayTitle(day)}
			</h2>
			{items.length === 0 ? (
				<p className="text-muted-foreground">Nada marcado.</p>
			) : (
				<ul className="space-y-2">
					{items.map((item) => (
						<AppointmentRow key={item.id} item={item} day={day} />
					))}
				</ul>
			)}
		</section>
	);
}

export function ListView({
	items,
	from,
	to,
}: {
	items: readonly Appointment[];
	from: string;
	to: string;
}) {
	if (items.length === 0) {
		return (
			<EmptyState icon={CalendarIcon} title="Nada marcado nestes 30 dias" />
		);
	}
	return (
		<div className="max-w-3xl space-y-8">
			{[...byDay(items, from, to)].map(
				([day, list]) =>
					list.length > 0 && <DayList key={day} day={day} items={list} />,
			)}
		</div>
	);
}
