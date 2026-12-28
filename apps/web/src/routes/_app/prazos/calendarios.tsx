import { Badge } from "@rito/ui/components/badge";
import { Card, CardHeader, CardTitle } from "@rito/ui/components/card";
import { Notice } from "@rito/ui/components/notice";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Disclosure } from "@/components/disclosure.tsx";
import { QueryView } from "@/components/query-view.tsx";
import { formatCivilDate, todayInOffice } from "@/lib/format.ts";
import {
	coverageOf,
	groupCalendarDays,
	incompleteCalendars,
} from "./-calendars.ts";
import { Closures } from "./-components/closures.tsx";
import { DeadlinesHeader } from "./-components/deadlines-header.tsx";
import { type CourtCalendar, calendarsQuery } from "./-queries.ts";

export const Route = createFileRoute("/_app/prazos/calendarios")({
	head: () => ({ meta: [{ title: "Feriados · Rito" }] }),
	component: Calendars,
});

const COVERAGE = {
	official: { tone: "success", label: "Completo" },
	partial: { tone: "warning", label: "Incompleto" },
	missing: { tone: "danger", label: "Falta" },
} as const;

const KINDS = {
	closed: null,
	recess: "recesso",
	suspended: "prazos suspensos",
	optional: "ponto facultativo, conta como dia útil",
	local: "só em algumas cidades, conta como dia útil",
} as const;

function Calendars() {
	const calendars = useQuery(calendarsQuery);
	return (
		<>
			<DeadlinesHeader />
			<div className="max-w-3xl space-y-6">
				<Closures />
				<Card>
					<CardHeader>
						<CardTitle description="Feriados e suspensões que o Rito usa na conta dos prazos.">
							Calendários dos tribunais
						</CardTitle>
					</CardHeader>
					<QueryView query={calendars}>
						{(items) => <CalendarList items={items} />}
					</QueryView>
				</Card>
			</div>
		</>
	);
}

function CalendarList({ items }: { items: readonly CourtCalendar[] }) {
	const currentYear = Number(todayInOffice().slice(0, 4));
	const incomplete = incompleteCalendars(items, currentYear);
	return (
		<>
			{incomplete.length > 0 && (
				<Notice
					tone="warning"
					title={`Sem calendário completo: ${incomplete.join(", ")}`}
				>
					<p>
						Nesses, o Rito conta como dia útil todo dia sem confirmação. O
						vencimento pode ser depois do calculado, nunca antes. Confira no
						site do tribunal.
					</p>
				</Notice>
			)}
			<ul className="divide-y">
				{items
					.filter(({ year }) => year >= currentYear)
					.map((calendar) => (
						<li
							key={`${calendar.courtCode} ${calendar.year}`}
							className="py-3 first:pt-0 last:pb-0"
						>
							<div className="flex flex-wrap items-center gap-3">
								<h3 className="min-w-28 text-lg font-semibold">
									{calendar.courtCode} {calendar.year}
								</h3>
								<Badge tone={COVERAGE[coverageOf(calendar)].tone}>
									{COVERAGE[coverageOf(calendar)].label}
								</Badge>
							</div>
							{calendar.note && <p className="mt-1">{calendar.note}</p>}
							{calendar.days.length > 0 && <CalendarDays calendar={calendar} />}
						</li>
					))}
			</ul>
		</>
	);
}

function CalendarDays({ calendar }: { calendar: CourtCalendar }) {
	return (
		<Disclosure title="Ver os dias e a fonte">
			<ul className="space-y-1.5">
				{groupCalendarDays(calendar.days).map((group) => (
					<li key={`${group.from} ${group.name}`}>
						<span className="font-medium tabular-nums">
							{group.from === group.to
								? formatCivilDate(group.from)
								: `${formatCivilDate(group.from)} a ${formatCivilDate(group.to)}`}
						</span>
						: {group.name}
						{KINDS[group.kind] && (
							<span className="text-muted-foreground">
								{" "}
								({KINDS[group.kind]})
							</span>
						)}
					</li>
				))}
			</ul>
			<p className="mt-3">
				Fonte:{" "}
				{calendar.sources.map((source, index) => (
					<span key={source.url}>
						{index > 0 && ", "}
						<a
							href={source.url}
							target="_blank"
							rel="noreferrer"
							className="text-primary underline underline-offset-4"
						>
							{source.title}
						</a>
					</span>
				))}
				{calendar.capturedOn &&
					`. Consultada em ${formatCivilDate(calendar.capturedOn)}.`}
			</p>
		</Disclosure>
	);
}
