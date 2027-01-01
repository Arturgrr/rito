import type { ComboboxOption } from "@rito/ui/components/combobox";
import { z } from "zod";
import type { CalculationInput, StoredCalculation } from "./-queries.ts";

const option = z.custom<ComboboxOption>().nullable();
const date = z.iso.date("Digite uma data que exista, como 09/03/2027.");

export const calculationFields = z.object({
	court: option,
	basis: z.enum(["availableOn", "publishedOn"]),
	baseOn: z.string(),
	days: z.string(),
	/** Vazio: há dúvida, e a pessoa precisa responder. */
	counting: z.enum(["", "business_days", "calendar_days"]),
	doubled: z.boolean(),
	recess: z.enum(["auto", "suspends", "runs"]),
	locality: z.string(),
});
export type CalculationFields = z.output<typeof calculationFields>;

export const deadlineFields = calculationFields
	.extend({
		title: z
			.string()
			.trim()
			.min(2, "Escreva o que precisa ser feito.")
			.max(300, "Escreva no máximo 300 letras."),
		case: option,
		/** `keep` só existe ao alterar um prazo que já tem data. */
		mode: z.enum(["keep", "calculate", "date"]),
		otherDate: z.boolean(),
		dueOn: z.string(),
		notes: z.string().trim().max(5000, "Escreva no máximo 5.000 letras."),
		reason: z.string().trim(),
	})
	.superRefine((values, ctx) => {
		const check = (
			path: keyof typeof values,
			valid: boolean,
			message: string,
		) => {
			if (!valid) ctx.addIssue({ code: "custom", path: [path], message });
		};
		const dateMessage = "Digite uma data que exista, como 09/03/2027.";
		if (values.mode === "calculate") {
			check("court", values.court !== null, "Escolha o tribunal.");
			check("baseOn", date.safeParse(values.baseOn).success, dateMessage);
			check(
				"counting",
				values.counting !== "",
				"Escolha se os dias são úteis ou corridos.",
			);
			check("days", readDays(values.days) !== null, "Digite de 1 a 3650.");
			check(
				"locality",
				values.locality.trim().length !== 1,
				"Escreva o nome da cidade ou deixe em branco.",
			);
		}
		if (
			values.mode === "date" ||
			(values.mode === "calculate" && values.otherDate)
		) {
			check("dueOn", date.safeParse(values.dueOn).success, dateMessage);
		}
		check(
			"reason",
			values.reason.length !== 1,
			"Escreva um pouco mais ou deixe em branco.",
		);
	});
export type DeadlineFields = z.input<typeof deadlineFields>;

function readDays(text: string): number | null {
	const days = /^\d{1,4}$/.test(text.trim()) ? Number(text) : 0;
	return days >= 1 && days <= 3650 ? days : null;
}

/** O que mandar para a conta, ou `null` enquanto faltar algum dado. */
export function toCalculationInput(
	values: CalculationFields,
): CalculationInput | null {
	const days = readDays(values.days);
	const locality = values.locality.trim();
	if (
		!values.court ||
		days === null ||
		values.counting === "" ||
		!date.safeParse(values.baseOn).success ||
		locality.length === 1
	) {
		return null;
	}
	return {
		courtCode: values.court.value,
		[values.basis]: values.baseOn,
		days,
		counting: values.counting,
		doubled: values.doubled,
		...(values.recess !== "auto" && { recess: values.recess }),
		...(locality && { locality }),
	};
}

export const EMPTY_CALCULATION: CalculationFields = {
	court: null,
	basis: "availableOn",
	baseOn: "",
	days: "",
	counting: "business_days",
	doubled: false,
	recess: "auto",
	locality: "",
};

/** Preenche o formulário com uma conta já feita, para refazer mudando só o que estava errado. */
export function fromCalculation(
	input: StoredCalculation["input"],
	court: ComboboxOption,
): CalculationFields {
	return {
		court,
		basis: input.availableOn ? "availableOn" : "publishedOn",
		baseOn: input.availableOn ?? input.publishedOn ?? "",
		days: String(input.days),
		counting: input.counting,
		doubled: input.doubled,
		recess: input.recess ?? "auto",
		locality: input.locality ?? "",
	};
}

export interface DeadlinePayload {
	title: string;
	notes: string | null;
	caseId: string | null;
	reason: string | null;
	/** Ausente se a data não muda. */
	dueOn?: string;
	calculation?: CalculationInput;
	/** Só ao alterar: a pessoa mesma escolheu úteis ou corridos. */
	countingConfirmed?: true;
}

/** Só o que a pessoa mudou: o resto pode ter sido alterado por outra enquanto o formulário estava aberto. */
export function changedFields(
	initial: DeadlineFields,
	{ title, notes, caseId, reason, ...date }: DeadlinePayload,
) {
	return {
		...date,
		...(title !== initial.title && { title }),
		...(notes !== (initial.notes || null) && { notes }),
		...(caseId !== (initial.case?.value ?? null) && { caseId }),
		...(reason && { reason }),
	};
}
