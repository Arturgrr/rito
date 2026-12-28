import {
	type AgentTool,
	AppError,
	addDays,
	civilDate,
	daysBetween,
	defineAgentTool,
	today,
} from "@rito/module-kit";
import { z } from "zod";
import type { AgendaService, When } from "./core/agenda-service.ts";
import { appointmentDetails } from "./core/inputs.ts";
import { officeInstant, officeIso } from "./core/office-time.ts";

const LIST_LIMIT = 50;
const MAX_RANGE_DAYS = 92;
const NOTES_LIMIT = 300;

const clock = z
	.string()
	.regex(/^([01]\d|2[0-3]):[0-5]\d$/, "use HH:MM, de 00:00 a 23:59");

export function agendaTools(service: AgendaService): AgentTool[] {
	return [
		defineAgentTool({
			name: "list_appointments",
			title: "Listar compromissos",
			description:
				"Lista audiências, reuniões, perícias e outros compromissos do escritório em um período (até 92 dias, 50 itens). Sem datas, mostra os próximos 30 dias. Horários no fuso de São Paulo. `proposed` ainda não foi confirmado por uma pessoa. Não mostra cancelados nem prazos processuais. Compromisso de caso sigiloso não liberado não aparece, então não afirme que um horário está livre.",
			effect: "read",
			input: z.object({
				from: civilDate.optional().describe("Primeiro dia, AAAA-MM-DD"),
				to: civilDate.optional().describe("Último dia, incluído"),
				caseId: z.uuid().optional(),
			}),
			async run(ctx, input) {
				const from = input.from ?? today();
				const to = input.to ?? addDays(from, 30);
				if (daysBetween(from, to) > MAX_RANGE_DAYS) {
					throw new AppError(
						"invalid_input",
						"Peça no máximo 92 dias por vez.",
					);
				}
				const { items, total } = await service.list(ctx, {
					from,
					to,
					caseId: input.caseId,
					page: 1,
					pageSize: LIST_LIMIT,
				});
				return {
					from,
					to,
					total,
					truncated: total > items.length,
					items: items.map((item) => ({
						id: item.id,
						title: item.title,
						kind: item.kind,
						status: item.status,
						...(item.allDay
							? { allDay: true, startsOn: item.startsOn, endsOn: item.endsOn }
							: { startsAt: item.startsAt, endsAt: item.endsAt }),
						location: item.location,
						videoUrl: item.videoUrl,
						caseId: item.caseId,
						caseTitle: item.caseTitle,
						notes: item.notes?.slice(0, NOTES_LIMIT) ?? null,
					})),
				};
			},
		}),
		defineAgentTool({
			name: "propose_appointment",
			title: "Propor compromisso",
			description:
				"Cria uma PROPOSTA de compromisso para uma pessoa revisar. Use quando pedirem para marcar algo. Não agenda, não confirma, não avisa ninguém e não remarca nem cancela: diga ao usuário que ele precisa confirmar na agenda do Rito. Data e hora são as do relógio de São Paulo. Sem `startTime`, vale o dia inteiro.",
			effect: "draft",
			input: appointmentDetails.extend({
				notes: appointmentDetails.shape.notes
					.unwrap()
					.unwrap()
					.max(2000)
					.nullable()
					.default(null),
				date: civilDate.describe("Dia, AAAA-MM-DD"),
				startTime: clock.nullable().default(null),
				durationMinutes: z.number().int().min(5).max(1440).default(60),
			}),
			async run(ctx, { date, startTime, durationMinutes, ...details }) {
				const proposal = await service.propose(ctx, {
					...details,
					when: whenOf(date, startTime, durationMinutes),
				});
				return {
					id: proposal.id,
					status: proposal.status,
					startsAt: proposal.startsAt,
					endsAt: proposal.endsAt,
					allDay: proposal.allDay,
					conflicts: proposal.conflicts,
					next: "Aguardando uma pessoa confirmar na agenda do Rito.",
				};
			},
		}),
	];
}

function whenOf(date: string, startTime: string | null, minutes: number): When {
	if (!startTime) return { allDay: true, startsOn: date, endsOn: date };
	const start = officeInstant(date, startTime);
	return {
		allDay: false,
		startsAt: officeIso(start),
		endsAt: officeIso(new Date(start.getTime() + minutes * 60_000)),
	};
}
