import { cn } from "@rito/ui/lib/utils";
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { Disclosure } from "@/components/disclosure.tsx";
import { formatCivilDate } from "@/lib/format.ts";
import { formatDayWithWeekday } from "@/lib/relative-date.ts";
import {
	type CountedDay,
	countingCalendar,
	describeTerm,
	groupSkipped,
	type SkippedRange,
} from "../-calculation.ts";
import { calendarNotes } from "../-calendars.ts";
import { calendarsQuery, type StoredCalculation } from "../-queries.ts";

/** A conta passo a passo, para a advogada conferir. Os avisos ficam com quem usa, perto da decisão. */
export function CalculationMemory({
	calculation: { input, result },
}: {
	calculation: StoredCalculation;
}) {
	const { weekends, ranges } = groupSkipped(result.skipped);
	const calendars = useQuery(calendarsQuery);
	const notes = calendarNotes(calendars.data ?? [], {
		courtCode: input.courtCode,
		from: input.availableOn ?? result.publishedOn,
		to: result.dueOn,
	});
	return (
		<div className="space-y-5">
			<dl className="space-y-3">
				<Step label="Tribunal">
					{input.courtCode}
					{input.locality && `, ${input.locality}`}
				</Step>
				{input.availableOn && (
					<Step label="Disponibilização">
						{formatDayWithWeekday(input.availableOn)}
					</Step>
				)}
				<Step
					label="Publicação"
					hint={
						input.availableOn
							? "Primeiro dia com expediente depois da disponibilização."
							: "Data informada."
					}
				>
					{formatDayWithWeekday(result.publishedOn)}
				</Step>
				<Step label="Primeiro dia contado">
					{formatDayWithWeekday(result.startsOn)}
				</Step>
				<Step label="Prazo">{describeTerm(input)}</Step>
				<Step label="Vencimento calculado">
					<strong className="font-semibold">
						{formatDayWithWeekday(result.dueOn)}
					</strong>
				</Step>
				<Step label="De 20/12 a 20/01">
					{input.recess === "runs" ||
					(input.recess === null && input.counting === "calendar_days")
						? "O prazo não fica suspenso"
						: "O prazo fica suspenso"}
				</Step>
				<Step
					label="Calendário oficial do tribunal"
					hint={notes.join(" ") || undefined}
				>
					{result.officialCalendar && notes.length === 0
						? "Usado na conta"
						: "Incompleto no Rito"}
				</Step>
			</dl>
			<div>
				<h3 className="font-semibold">Dias que não contaram</h3>
				{result.skipped.length === 0 ? (
					<p className="mt-1">Nenhum. Todos os dias contaram.</p>
				) : (
					<ul className="mt-1 space-y-1.5">
						{ranges.map((range) => (
							<li key={range.from}>
								<span className="font-medium tabular-nums">
									{describeRange(range)}
								</span>
								: {range.reason}
							</li>
						))}
						{weekends.length > 0 && (
							<li>
								<span className="font-medium">
									{ranges.length > 0
										? "Outros sábados e domingos"
										: "Sábados e domingos"}
								</span>
								:{" "}
								<span className="tabular-nums">
									{weekends.length > 12
										? `${weekends.length} dias, de ${formatCivilDate(weekends[0] ?? "")} a ${formatCivilDate(weekends.at(-1) ?? "")}`
										: weekends
												.map((date) => formatCivilDate(date).slice(0, 5))
												.join(", ")}
								</span>
							</li>
						)}
					</ul>
				)}
			</div>
			<CountingCalendar
				result={result}
				total={input.doubled ? input.days * 2 : input.days}
			/>
		</div>
	);
}

function describeRange({ from, to }: SkippedRange): string {
	return from === to
		? formatCivilDate(from)
		: `${formatCivilDate(from)} a ${formatCivilDate(to)}`;
}

function Step({
	label,
	hint,
	children,
}: {
	label: string;
	hint?: string | undefined;
	children: ReactNode;
}) {
	return (
		<div className="flex flex-col gap-x-6 sm:flex-row">
			<dt className="text-muted-foreground shrink-0 sm:w-56">{label}</dt>
			<dd className="min-w-0 tabular-nums">
				{children}
				{hint && (
					<span className="text-muted-foreground block text-sm">{hint}</span>
				)}
			</dd>
		</div>
	);
}

const WEEKDAYS = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];

const monthName = new Intl.DateTimeFormat("pt-BR", {
	timeZone: "UTC",
	month: "long",
	year: "numeric",
});

function CountingCalendar({
	result,
	total,
}: {
	result: StoredCalculation["result"];
	total: number;
}) {
	const months = countingCalendar(result, total);
	if (!months) return null;
	return (
		<Disclosure title="Ver no calendário, dia a dia">
			<p className="text-muted-foreground">
				O número embaixo da data é a posição do dia na contagem. Riscado não
				contou.
			</p>
			<div className="mt-3 grid gap-6 sm:grid-cols-2">
				{months.map(({ month, weeks }) => (
					<table key={month} className="w-full table-fixed text-center">
						<caption className="mb-1 text-left font-medium first-letter:uppercase">
							{monthName.format(new Date(`${month}T00:00:00Z`))}
						</caption>
						<thead>
							<tr>
								{WEEKDAYS.map((name) => (
									<th
										key={name}
										className="text-muted-foreground h-7 text-sm font-normal"
									>
										{name}
									</th>
								))}
							</tr>
						</thead>
						<tbody>
							{weeks.map((week) => (
								<tr key={week.find(Boolean)?.date}>
									{week.map((day, index) => (
										<DayCell key={day?.date ?? WEEKDAYS[index]} day={day} />
									))}
								</tr>
							))}
						</tbody>
					</table>
				))}
			</div>
		</Disclosure>
	);
}

function DayCell({ day }: { day: CountedDay | null }) {
	if (!day) return <td />;
	const { number, skipped, mark } = day;
	const outside = number === null && !skipped && mark === null;
	return (
		<td
			title={skipped ?? undefined}
			className={cn(
				"h-13 border align-middle tabular-nums",
				number !== null && "bg-info-soft",
				mark === "due" && "bg-primary text-primary-foreground",
				outside && "text-muted-foreground",
			)}
		>
			<span
				className={cn(
					"block leading-tight",
					skipped && "text-muted-foreground line-through",
				)}
			>
				{Number(day.date.slice(8))}
			</span>
			<span className="block text-xs leading-tight">
				{number !== null && `${number}º`}
				{mark === "published" && "publ."}
				{skipped && <span className="sr-only">não contou: {skipped}</span>}
			</span>
		</td>
	);
}
