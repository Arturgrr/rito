import { cn } from "@rito/ui/lib/utils";
import { todayInOffice } from "@/lib/format.ts";
import type { Appointment } from "../-queries.ts";
import { byDay } from "../-time.ts";
import { AppointmentChip } from "./appointment-chip.tsx";
import { DayList } from "./list-view.tsx";

const weekday = new Intl.DateTimeFormat("pt-BR", {
	timeZone: "UTC",
	weekday: "long",
});

/** Sete colunas quando cabem com letra legível; senão, um dia embaixo do outro. */
export function WeekView({
	items,
	from,
	to,
}: {
	items: readonly Appointment[];
	from: string;
	to: string;
}) {
	const days = [...byDay(items, from, to)];
	const today = todayInOffice();
	return (
		<>
			<div className="space-y-6 xl:hidden">
				{days.map(([day, list]) => (
					<DayList key={day} day={day} items={list} />
				))}
			</div>
			<ol className="bg-card hidden min-h-96 grid-cols-7 divide-x rounded-xl border xl:grid">
				{days.map(([day, list]) => (
					<li key={day} className="min-w-0 p-2">
						<h2 className="mb-3 text-center">
							<span className="text-muted-foreground block text-sm">
								{weekday
									.format(new Date(`${day}T00:00:00Z`))
									.replace("-feira", "")}
							</span>
							<span
								className={cn(
									"mx-auto grid size-9 place-items-center rounded-full text-lg font-semibold",
									day === today && "bg-primary text-primary-foreground",
								)}
							>
								{Number(day.slice(8))}
							</span>
							{day === today && <span className="sr-only">hoje</span>}
						</h2>
						<div className="space-y-2">
							{list.map((item) => (
								<AppointmentChip key={item.id} item={item} day={day} />
							))}
						</div>
					</li>
				))}
			</ol>
		</>
	);
}
