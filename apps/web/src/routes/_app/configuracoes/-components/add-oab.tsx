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
import { PlusIcon } from "lucide-react";
import { useState } from "react";
import { z } from "zod";
import { revalidateLogic, useAppForm } from "@/components/form.tsx";
import { api, errorMessage, unwrap } from "@/lib/api.ts";
import { STATES, state } from "@/lib/states.ts";
import { oabsQuery } from "../-queries.ts";

const schema = z.object({
	lawyerName: z
		.string()
		.trim()
		.min(3, "Digite o nome como aparece nas publicações."),
	number: z
		.string()
		.trim()
		.regex(
			/^[\d.\s-]*\d[\d.\s-]*[A-Za-z]?$/,
			"Digite só o número da inscrição, como 123456.",
		),
	state,
});

export function AddOab() {
	const [open, setOpen] = useState(false);
	return (
		<Dialog open={open} onOpenChange={setOpen}>
			<DialogTrigger
				render={
					<Button>
						<PlusIcon aria-hidden />
						Adicionar OAB
					</Button>
				}
			/>
			<DialogContent title="Adicionar OAB">
				<AddOabForm onDone={() => setOpen(false)} />
			</DialogContent>
		</Dialog>
	);
}

/** Separado do botão para nascer vazio a cada vez que a janela abre. */
function AddOabForm({ onDone }: { onDone: () => void }) {
	const queryClient = useQueryClient();
	const add = useMutation({
		meta: { inlineError: true },
		mutationFn: (body: z.output<typeof schema>) =>
			unwrap(api.POST("/identity/oab-registrations", { body })),
		async onSuccess() {
			await queryClient.invalidateQueries({ queryKey: oabsQuery.queryKey });
			toast.success("OAB adicionada.");
			onDone();
		},
	});
	const form = useAppForm({
		defaultValues: { lawyerName: "", number: "", state: "MG" },
		validationLogic: revalidateLogic(),
		validators: { onDynamic: schema },
		onSubmit: ({ value }) => add.mutateAsync(schema.parse(value)),
	});
	return (
		<form.AppForm>
			<form.Form>
				{add.isError && (
					<Notice tone="danger">{errorMessage(add.error)}</Notice>
				)}
				<form.AppField name="lawyerName">
					{(field) => (
						<field.TextField
							label="Nome do advogado ou advogada"
							hint="Como aparece nas publicações."
							autoComplete="off"
						/>
					)}
				</form.AppField>
				<div className="grid grid-cols-[1fr_7rem] gap-3">
					<form.AppField name="number">
						{(field) => <field.TextField label="Número" autoComplete="off" />}
					</form.AppField>
					<form.AppField name="state">
						{(field) => <field.SelectField label="Estado" options={STATES} />}
					</form.AppField>
				</div>
				<DialogFooter>
					<DialogClose render={<Button variant="outline">Cancelar</Button>} />
					<form.SubmitButton>Adicionar</form.SubmitButton>
				</DialogFooter>
			</form.Form>
		</form.AppForm>
	);
}
