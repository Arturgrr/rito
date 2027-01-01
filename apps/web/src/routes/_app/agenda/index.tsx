import { Button } from "@rito/ui/components/button";
import { PageHeader } from "@rito/ui/components/page-header";
import { Segmented } from "@rito/ui/components/segmented";
import { formatMonth, isCivilDate } from "@rito/ui/lib/civil-date";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { ChevronLeftIcon, ChevronRightIcon, PlusIcon } from "lucide-react";
import { z } from "zod";
import { QueryView } from "@/components/query-view.tsx";
import { todayInOffice } from "@/lib/format.ts";
import { AppointmentPanel } from "./-components/appointment-panel.tsx";
import { ListView } from "./-components/list-view.tsx";
import { MonthView } from "./-components/month-view.tsx";
import { NewAppointment } from "./-components/new-appointment.tsx";
import { Proposals } from "./-components/proposals.tsx";
import { WeekView } from "./-components/week-view.tsx";
import { appointmentsQuery } from "./-queries.ts";
import { describePeriod, periodOf, shift } from "./-time.ts";
import { useMediaQuery } from "./-use-media-query.ts";

const view = z.enum(["lista", "semana", "mes"]);

export const Route = createFileRoute("/_app/agenda/")({
	validateSearch: z.object({
		/** Compromisso aberto. Os avisos apontam para `/agenda?id=`. */
		id: z.coerce.string().optional().catch(undefined),
		ver: view.optional().catch(undefined),
		/** Dia de referência. Sem ele, hoje. */
		dia: z.string().refine(isCivilDate).optional().catch(undefined),
	}),
	head: () => ({ meta: [{ title: "Agenda · Rito" }] }),
	component: Agenda,
});

const VIEWS = [
	{ value: "lista", label: "Lista" },
	{ value: "semana", label: "Semana" },
	{ value: "mes", label: "Mês" },
] as const;

function Agenda() {
	const search = Route.useSearch();
	const navigate = Route.useNavigate();
	const wide = useMediaQuery("(min-width: 80rem)");
	const shown = search.ver ?? (wide ? "semana" : "lista");
	const day = search.dia ?? todayInOffice();
	const period = periodOf(shown, day);
	const appointments = useQuery(appointmentsQuery(period));

	const go = (next: Partial<typeof search>) =>
		void navigate({
			resetScroll: false,
			search: (previous) => ({ ...previous, ...next }),
		});

	return (
		<>
			<PageHeader
				title="Agenda"
				actions={
					<NewAppointment
						date={day}
						trigger={
							<Button>
								<PlusIcon aria-hidden />
								Novo compromisso
							</Button>
						}
					/>
				}
			/>
			<Proposals />
			<div className="mb-5 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
				<div className="flex flex-wrap items-center gap-x-4 gap-y-2 max-sm:w-full max-sm:justify-between">
					<div className="flex gap-2">
						<Button
							variant="outline"
							size="icon"
							aria-label="Período anterior"
							onClick={() => go({ dia: shift(shown, day, -1) })}
						>
							<ChevronLeftIcon aria-hidden />
						</Button>
						<Button variant="outline" onClick={() => go({ dia: undefined })}>
							Hoje
						</Button>
						<Button
							variant="outline"
							size="icon"
							aria-label="Próximo período"
							onClick={() => go({ dia: shift(shown, day, 1) })}
						>
							<ChevronRightIcon aria-hidden />
						</Button>
					</div>
					<p
						aria-live="polite"
						className="font-semibold tabular-nums first-letter:uppercase"
					>
						{shown === "mes"
							? formatMonth(day)
							: describePeriod(period.from, period.to)}
					</p>
				</div>
				<Segmented
					aria-label="Como ver a agenda"
					className="max-sm:w-full"
					options={VIEWS}
					value={shown}
					onValueChange={(ver) => go({ ver })}
				/>
			</div>
			<QueryView query={appointments}>
				{(items) => (
					<div className={appointments.isPlaceholderData ? "opacity-60" : ""}>
						{shown === "lista" && <ListView items={items} {...period} />}
						{shown === "semana" && <WeekView items={items} {...period} />}
						{shown === "mes" && (
							<MonthView
								items={items}
								{...period}
								day={day}
								onSelect={(dia) => go({ dia })}
							/>
						)}
					</div>
				)}
			</QueryView>
			<AppointmentPanel id={search.id} onClose={() => go({ id: undefined })} />
		</>
	);
}
