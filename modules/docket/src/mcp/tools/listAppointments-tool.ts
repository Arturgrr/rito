import { civilDate, defineAgentTool } from "@rito/module-kit";
import { z } from "zod";
import type { ListAppointmentsForAgentUseCase } from "../../usecases/appointments/listAppointmentsForAgent-usecase.ts";

const NOTES_LIMIT = 300;

export const listAppointmentsTool = (
	useCase: ListAppointmentsForAgentUseCase,
) =>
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
			const { from, to, total, items } = await useCase.execute(ctx, input);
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
	});
