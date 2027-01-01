import type { paths } from "@rito/api-client";
import { addDays } from "@rito/ui/lib/civil-date";
import { keepPreviousData, queryOptions } from "@tanstack/react-query";
import { allPages } from "@/lib/all-pages.ts";
import { api, unwrap } from "@/lib/api.ts";

/** Tudo da agenda. Um compromisso aparece em várias telas: ao alterar, invalide por aqui. */
export const agendaKey = ["agenda"] as const;

const REFRESH_MS = 5 * 60_000;

type Filter = Omit<
	NonNullable<paths["/agenda/appointments"]["get"]["parameters"]["query"]>,
	"page" | "pageSize"
>;

const list = (query: Filter, signal: AbortSignal) =>
	allPages((page) =>
		unwrap(
			api.GET("/agenda/appointments", {
				params: { query: { ...query, ...page } },
				signal,
			}),
		),
	);
const getAppointment = (id: string, signal: AbortSignal) =>
	unwrap(
		api.GET("/agenda/appointments/{id}", { params: { path: { id } }, signal }),
	);

export type Appointment = Awaited<ReturnType<typeof list>>[number];
export type AppointmentDetail = Awaited<ReturnType<typeof getAppointment>>;
export type AppointmentKind = Appointment["kind"];
export type CreateBody =
	paths["/agenda/appointments"]["post"]["requestBody"]["content"]["application/json"];

/** Os cancelados ficam de fora. */
export const appointmentsQuery = (range: { from: string; to: string }) =>
	queryOptions({
		queryKey: [...agendaKey, "list", range],
		queryFn: ({ signal }) => list(range, signal),
		placeholderData: keepPreviousData,
		refetchInterval: REFRESH_MS,
	});

/** Propostas de IA à espera de decisão, inclusive as que já passaram da data sem ninguém ver. */
export const proposalsQuery = (today: string) =>
	queryOptions({
		queryKey: [...agendaKey, "proposals", today],
		queryFn: ({ signal }) =>
			list(
				{
					status: "proposed",
					from: addDays(today, -90),
					to: addDays(today, 730),
				},
				signal,
			),
		refetchInterval: REFRESH_MS,
	});

export const appointmentQuery = (id: string) =>
	queryOptions({
		queryKey: [...agendaKey, "detail", id],
		queryFn: ({ signal }) => getAppointment(id, signal),
	});
