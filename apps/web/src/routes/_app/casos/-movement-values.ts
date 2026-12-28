import { addDays, isCivilDate } from "@rito/ui/lib/civil-date";
import { z } from "zod";
import { todayInOffice } from "@/lib/format.ts";
import { normalizeTime } from "@/lib/masks.ts";
import { isTime, officeInstant } from "../agenda/-time.ts";

export const movementSchema = z
	.object({
		proceedingId: z.string().nullable(),
		date: z.string(),
		/** Opcional: nem todo tribunal mostra a hora. */
		time: z.string().trim(),
		title: z
			.string()
			.trim()
			.min(2, "Escreva o andamento, como aparece no tribunal.")
			.max(500, "Use no máximo 500 letras. O resto vai em “Detalhes”."),
		detail: z.string().trim().max(20_000, "O texto passou do tamanho máximo."),
	})
	.superRefine((value, issues) => {
		const fail = (path: "proceedingId" | "date" | "time", message: string) =>
			issues.addIssue({ code: "custom", path: [path], message });
		if (!value.proceedingId) fail("proceedingId", "Escolha o processo.");
		const today = todayInOffice();
		if (!isCivilDate(value.date)) fail("date", "Escolha o dia.");
		else if (value.date > today) {
			fail("date", "O dia do andamento não pode ser depois de hoje.");
		} else if (value.date < addDays(today, -80 * 365)) {
			fail("date", "Confira o ano.");
		}
		if (value.time !== "" && !isTime(value.time)) {
			fail("time", "Digite a hora, como 14:30, ou deixe em branco.");
		}
	});
export type MovementValues = z.input<typeof movementSchema>;

/** Sem hora, vale a meia-noite de São Paulo; a linha do tempo mostra só o dia. */
export function movementBody(values: MovementValues) {
	return {
		occurredAt: officeInstant(
			values.date,
			values.time.trim() ? normalizeTime(values.time) : "00:00",
		),
		title: values.title.trim(),
		detail: values.detail.trim() || null,
	};
}
