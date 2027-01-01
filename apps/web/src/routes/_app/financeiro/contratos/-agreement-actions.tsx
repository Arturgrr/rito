import { Button } from "@rito/ui/components/button";
import { DialogClose, DialogFooter } from "@rito/ui/components/dialog";
import { z } from "zod";
import { revalidateLogic, useAppForm } from "@/components/form.tsx";
import { api, unwrap } from "@/lib/api.ts";
import { formatMoney } from "@/lib/format.ts";
import { FormDialog } from "../-form-dialog.tsx";
import {
	centsOf,
	formatPercent,
	moneyText,
	percentOf,
	toCents,
} from "../-money.ts";
import type { Agreement } from "../-queries.ts";
import { useFormAction } from "../-use-form-action.ts";
import { useSubmissionKey } from "../-use-submission-key.ts";
import { CloseForm } from "./-close-form.tsx";

export function AgreementActions({ agreement }: { agreement: Agreement }) {
	const { successFeeBps, status } = agreement;
	return (
		<>
			<FormDialog
				trigger={<Button variant="outline">Editar</Button>}
				title="Editar contrato"
				description="Valores e parcelas não mudam por aqui."
			>
				{(onDone) => <EditForm agreement={agreement} onDone={onDone} />}
			</FormDialog>
			{status === "active" && (
				<FormDialog
					trigger={<Button variant="outline">Encerrar contrato</Button>}
					title="Encerrar contrato"
				>
					{(onDone) => <CloseForm agreement={agreement} onDone={onDone} />}
				</FormDialog>
			)}
			{status === "active" && successFeeBps !== null && (
				<FormDialog
					trigger={<Button>Cobrar êxito</Button>}
					title="Cobrar honorários de êxito"
					description={`O contrato prevê ${formatPercent(successFeeBps)} do que o cliente ganhar.`}
				>
					{(onDone) => (
						<SuccessFeeForm
							id={agreement.id}
							basisPoints={successFeeBps}
							onDone={onDone}
						/>
					)}
				</FormDialog>
			)}
		</>
	);
}

function EditForm({
	agreement,
	onDone,
}: {
	agreement: Agreement;
	onDone: () => void;
}) {
	const submit = useFormAction(onDone);
	const form = useAppForm({
		defaultValues: {
			description: agreement.description,
			notes: agreement.notes ?? "",
		},
		validationLogic: revalidateLogic(),
		validators: {
			onDynamic: z.object({
				description: z
					.string()
					.trim()
					.min(2, "Diga do que são os honorários.")
					.max(200, "Escreva no máximo 200 letras."),
				notes: z.string().trim().max(2000, "Escreva no máximo 2.000 letras."),
			}),
		},
		onSubmit: ({ value }) =>
			submit(
				() =>
					unwrap(
						api.PATCH("/finance/agreements/{id}", {
							params: { path: { id: agreement.id } },
							body: {
								description: value.description.trim(),
								notes: value.notes.trim() || null,
							},
						}),
					),
				"Contrato salvo.",
			),
	});
	return (
		<form.AppForm>
			<form.Form>
				<form.AppField name="description">
					{(field) => <field.TextField label="Honorários de quê" />}
				</form.AppField>
				<form.AppField name="notes">
					{(field) => (
						<field.TextareaField label="Observação" optional rows={4} />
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

function SuccessFeeForm({
	id,
	basisPoints,
	onDone,
}: {
	id: string;
	basisPoints: number;
	onDone: () => void;
}) {
	const submit = useFormAction(onDone);
	const idempotencyKey = useSubmissionKey();
	const form = useAppForm({
		defaultValues: { base: "", dueOn: "" },
		validationLogic: revalidateLogic(),
		validators: {
			onDynamic: z.object({
				base: moneyText,
				dueOn: z.iso.date("Informe a data do vencimento."),
			}),
		},
		onSubmit: ({ value }) =>
			submit(
				() =>
					unwrap(
						api.POST("/finance/agreements/{id}/success-fee", {
							params: { path: { id } },
							body: {
								idempotencyKey,
								baseCents: centsOf(value.base),
								dueOn: value.dueOn,
							},
						}),
					),
				"Honorários de êxito lançados.",
			),
	});
	return (
		<form.AppForm>
			<form.Form>
				<form.AppField name="base">
					{(field) => {
						const base = toCents(field.state.value);
						return (
							<field.TextField
								label="Quanto o cliente ganhou (R$)"
								inputMode="decimal"
								autoComplete="off"
								placeholder="0,00"
								hint={
									base === null
										? undefined
										: `Honorários: ${formatPercent(basisPoints)} de ${formatMoney(base)} = ${formatMoney(percentOf(base, basisPoints))}`
								}
							/>
						);
					}}
				</form.AppField>
				<form.AppField name="dueOn">
					{(field) => <field.DateField label="Vencimento" />}
				</form.AppField>
				<DialogFooter>
					<DialogClose render={<Button variant="outline">Cancelar</Button>} />
					<form.SubmitButton>Lançar cobrança</form.SubmitButton>
				</DialogFooter>
			</form.Form>
		</form.AppForm>
	);
}
