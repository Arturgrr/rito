import { Button } from "@rito/ui/components/button";
import { DialogClose, DialogFooter } from "@rito/ui/components/dialog";
import type { ReactNode } from "react";
import { z } from "zod";
import { revalidateLogic, useAppForm } from "@/components/form.tsx";
import { api, unwrap } from "@/lib/api.ts";
import { useCaseOptions } from "@/lib/case-client.ts";
import { useDecision } from "@/lib/use-decision.ts";
import { deadlinesKey, type Task } from "../-queries.ts";

const schema = z.object({
	title: z
		.string()
		.trim()
		.min(2, "Escreva o que precisa ser feito.")
		.max(300, "Escreva no máximo 300 letras."),
	dueOn: z
		.literal("")
		.or(z.iso.date("Digite uma data que exista, como 09/03/2027.")),
	case: z.object({ value: z.string(), label: z.string() }).nullable(),
	notes: z.string().trim().max(5000, "Escreva no máximo 5.000 letras."),
});

export function TaskForm({
	task,
	deadlineId,
	onDone,
	children,
}: {
	task?: Task;
	deadlineId?: string | undefined;
	onDone: () => void;
	/** Ação extra no rodapé. */
	children?: ReactNode;
}) {
	const decide = useDecision(deadlinesKey);
	const cases = useCaseOptions();
	// A tarefa de um prazo já segue o caso dele.
	const linked = task?.deadlineId ?? deadlineId;
	const defaultValues: z.input<typeof schema> = {
		title: task?.title ?? "",
		dueOn: task?.dueOn ?? "",
		case: task?.caseId
			? { value: task.caseId, label: task.caseTitle ?? "Caso vinculado" }
			: null,
		notes: task?.notes ?? "",
	};
	const form = useAppForm({
		defaultValues,
		validationLogic: revalidateLogic(),
		validators: { onDynamic: schema },
		async onSubmit({ value }) {
			const parsed = schema.parse(value);
			const fields = {
				title: parsed.title,
				dueOn: parsed.dueOn || null,
				notes: parsed.notes || null,
				...(!linked && { caseId: parsed.case?.value ?? null }),
			};
			try {
				const saved = await decide(
					() =>
						task
							? unwrap(
									api.PATCH("/deadlines/tasks/{id}", {
										params: { path: { id: task.id } },
										body: { version: task.version, ...fields },
									}),
								)
							: unwrap(
									api.POST("/deadlines/tasks", {
										body: { ...fields, deadlineId: deadlineId ?? null },
									}),
								),
					task ? "Tarefa alterada." : "Tarefa criada.",
				);
				// No conflito a janela continua aberta: fechar jogaria fora o que foi digitado.
				if (saved) onDone();
			} catch {
				// Já avisado por `useDecision`.
			}
		},
	});
	return (
		<form.AppForm>
			<form.Form>
				<form.AppField name="title">
					{(field) => (
						<field.TextField label="O que fazer" autoComplete="off" />
					)}
				</form.AppField>
				<form.AppField name="dueOn">
					{(field) => <field.DateField label="Para quando" optional />}
				</form.AppField>
				{!linked && (
					<form.AppField name="case">
						{(field) => (
							<field.ComboboxField label="Caso" optional {...cases} />
						)}
					</form.AppField>
				)}
				<form.AppField name="notes">
					{(field) => <field.TextareaField label="Anotações" optional />}
				</form.AppField>
				<DialogFooter>
					{children}
					<DialogClose render={<Button variant="outline">Cancelar</Button>} />
					<form.SubmitButton>
						{task ? "Salvar" : "Criar tarefa"}
					</form.SubmitButton>
				</DialogFooter>
			</form.Form>
		</form.AppForm>
	);
}
