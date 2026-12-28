import { formatCivilDateLong, monthGrid } from "@rito/ui/lib/civil-date";
import { cn } from "@rito/ui/lib/utils";
import { todayInOffice } from "@/lib/format.ts";
import type { Appointment } from "../-queries.ts";
import { byDay } from "../-time.ts";
import { AppointmentChip } from "./appointment-chip.tsx";
import { DayList } from "./list-view.tsx";

const WEEKDAYS = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const FITS = 3;

/** Grade do mês e, embaixo, o dia escolhido por extenso: no celular a grade só diz onde há algo. */
export function MonthView({
	items,
	from,
	to,
	day: selected,
	onSelect,
}: {
	items: readonly Appointment[];
	from: string;
	to: string;
	day: string;
	onSelect: (day: string) => void;
}) {
	const days = byDay(items, from, to);
	const today = todayInOffice();
	return (
		<div className="space-y-6">
			<table className="bg-card w-full table-fixed border-separate border-spacing-0 overflow-hidden rounded-xl border">
				<thead>
					<tr>
						{WEEKDAYS.map((name) => (
							<th
								key={name}
								scope="col"
								className="text-muted-foreground h-9 border-b text-sm font-medium"
							>
								{name}
							</th>
						))}
					</tr>
				</thead>
				<tbody>
					{monthGrid(selected).map((week, index) => (
						<tr key={week[0]}>
							{week.map((day) => {
								const list = days.get(day) ?? [];
								const hidden = list.length - FITS;
								return (
									<td
										key={day}
										className={cn(
											"h-14 border-l p-0 align-top first:border-l-0 md:h-32",
											index > 0 && "border-t",
											day === selected && "bg-accent/40",
										)}
									>
										<button
											type="button"
											aria-label={`${formatCivilDateLong(day)}, ${describeCount(list.length)}`}
											aria-pressed={day === selected}
											aria-current={day === today ? "date" : undefined}
											onClick={() => onSelect(day)}
											className="focus-visible:ring-ring/50 flex w-full flex-col items-center gap-1 rounded-md p-1 outline-none focus-visible:ring-3 focus-visible:ring-inset max-md:h-14"
										>
											<span
												className={cn(
													"grid size-8 place-items-center rounded-full tabular-nums",
													day.slice(0, 7) !== selected.slice(0, 7) &&
														"text-muted-foreground",
													day === selected && "ring-primary ring-2",
													day === today &&
														"bg-primary text-primary-foreground font-semibold",
												)}
											>
												{Number(day.slice(8))}
											</span>
											{list.length > 0 && (
												<span aria-hidden className="flex gap-1 md:hidden">
													{list.slice(0, FITS).map((item) => (
														<span
															key={item.id}
															className={cn(
																"size-1.5 rounded-full",
																item.status === "proposed"
																	? "bg-warning"
																	: item.status === "done"
																		? "bg-muted-foreground"
																		: "bg-primary",
															)}
														/>
													))}
												</span>
											)}
										</button>
										<div className="hidden space-y-1 px-1 pb-1 md:block">
											{list.slice(0, FITS).map((item) => (
												<AppointmentChip
													key={item.id}
													item={item}
													day={day}
													compact
												/>
											))}
											{hidden > 0 && (
												<p className="text-muted-foreground px-2 text-sm">
													mais {hidden}
												</p>
											)}
										</div>
									</td>
								);
							})}
						</tr>
					))}
				</tbody>
			</table>
			<DayList
				day={selected}
				items={days.get(selected) ?? []}
				className="max-w-3xl"
			/>
		</div>
	);
}

function describeCount(count: number): string {
	if (count === 0) return "nada marcado";
	return count === 1 ? "1 compromisso" : `${count} compromissos`;
}
