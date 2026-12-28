import { Button } from "@rito/ui/components/button";
import {
	Dialog,
	DialogClose,
	DialogContent,
	DialogFooter,
	DialogTrigger,
} from "@rito/ui/components/dialog";
import { Notice } from "@rito/ui/components/notice";
import { toast } from "@rito/ui/components/toast";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { z } from "zod";
import { revalidateLogic, useAppForm } from "@/components/form.tsx";
import { api, errorMessage, unwrap } from "@/lib/api.ts";
import { formatCnj } from "@/lib/format.ts";
import { INSTANCE_OPTIONS } from "../-labels.ts";
import { casesKey, type Proceeding } from "../-queries.ts";

const schema = z.object({
	instance: z.enum(["first", "second", "superior"]).nullable(),
	proceedingClass: z.string().trim().max(200, "Use no máximo 200 letras."),
	courtUnit: z.string().trim().max(200, "Use no máximo 200 letras."),
	sealed: z.boolean(),
});

export function EditProceeding({ proceeding }: { proceeding: Proceeding }) {
	const [open, setOpen] = useState(false);
	return (
		<Dialog open={open} onOpenChange={setOpen}>
			<DialogTrigger
				render={
					<Button variant="outline" size="sm">
						Editar dados
					</Button>
				}
			/>
			<DialogContent
				title="Dados do processo"
				description={formatCnj(proceeding.cnjNumber)}
			>
				<EditForm proceeding={proceeding} onDone={() => setOpen(false)} />
			</DialogContent>
		</Dialog>
	);
}

function EditForm({
	proceeding,
	onDone,
}: {
	proceeding: Proceeding;
	onDone: () => void;
}) {
	const queryClient = useQueryClient();
	const save = useMutation({
		meta: { inlineError: true },
		mutationFn: (body: z.output<typeof schema>) =>
			unwrap(
				api.PATCH("/cases/proceedings/{id}", {
					params: { path: { id: proceeding.id } },
					body,
				}),
			),
		async onSuccess() {
			await queryClient.invalidateQueries({ queryKey: casesKey });
			toast.success("Processo atualizado.");
			onDone();
		},
	});
	const defaultValues: z.input<typeof schema> = {
		instance: proceeding.instance,
		proceedingClass: proceeding.proceedingClass ?? "",
		courtUnit: proceeding.courtUnit ?? "",
		sealed: proceeding.sealed,
	};
	const form = useAppForm({
		defaultValues,
		validationLogic: revalidateLogic(),
		validators: { onDynamic: schema },
		onSubmit: ({ value }) => save.mutateAsync(schema.parse(value)),
	});
	return (
		<form.AppForm>
			<form.Form>
				{save.isError && (
					<Notice tone="danger">{errorMessage(save.error)}</Notice>
				)}
				<form.AppField name="proceedingClass">
					{(field) => (
						<field.TextField
							label="Tipo de ação"
							placeholder="Ex.: Procedimento comum cível"
							optional
							autoComplete="off"
						/>
					)}
				</form.AppField>
				<form.AppField name="courtUnit">
					{(field) => (
						<field.TextField
							label="Vara ou órgão julgador"
							placeholder="Ex.: 2ª Vara de Família de Belo Horizonte"
							optional
							autoComplete="off"
						/>
					)}
				</form.AppField>
				<form.AppField name="instance">
					{(field) => (
						<field.SelectField
							label="Instância"
							optional
							options={INSTANCE_OPTIONS}
						/>
					)}
				</form.AppField>
				<form.AppField name="sealed">
					{(field) => (
						<>
							<field.CheckboxField label="Corre em segredo de justiça" />
							{field.state.value !== proceeding.sealed && (
								<Notice tone="warning">
									{field.state.value
										? "O caso ficará escondido dos agentes de IA até você liberar."
										: "Sem o segredo, os agentes de IA podem voltar a ver o caso. Confira no fim da tela do caso."}
								</Notice>
							)}
						</>
					)}
				</form.AppField>
				<DialogFooter>
					<DialogClose render={<Button variant="outline">Cancelar</Button>} />
					<form.SubmitButton>Salvar</form.SubmitButton>
				</DialogFooter>
			</form.Form>
		</form.AppForm>
	);
}
