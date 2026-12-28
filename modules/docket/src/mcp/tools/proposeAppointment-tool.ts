import { civilDate, defineAgentTool } from "@rito/module-kit";
import { z } from "zod";
import { appointmentDetails } from "../../usecases/appointments/appointment-fields.ts";
import type { ProposeAppointmentUseCase } from "../../usecases/appointments/proposeAppointment-usecase.ts";

const clock = z
	.string()
	.regex(/^([01]\d|2[0-3]):[0-5]\d$/, "use HH:MM, de 00:00 a 23:59");

export const proposeAppointmentTool = (useCase: ProposeAppointmentUseCase) =>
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
		async run(ctx, input) {
			const proposal = await useCase.execute(ctx, input);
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
	});
