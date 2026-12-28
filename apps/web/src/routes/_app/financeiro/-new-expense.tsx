import { Button } from "@rito/ui/components/button";
import type { ComboboxOption } from "@rito/ui/components/combobox";
import { DialogClose, DialogFooter } from "@rito/ui/components/dialog";
import { Notice } from "@rito/ui/components/notice";
import { useStore } from "@tanstack/react-form";
import { PlusIcon } from "lucide-react";
import { z } from "zod";
import { revalidateLogic, useAppForm } from "@/components/form.tsx";
import { api, unwrap } from "@/lib/api.ts";
import { useCaseOptions, useClientOptions } from "@/lib/case-client.ts";
import { todayInOffice } from "@/lib/format.ts";
import { FormDialog } from "./-form-dialog.tsx";
import { centsOf, moneyHint, moneyText } from "./-money.ts";
import { useFormAction } from "./-use-form-action.ts";

export function NewExpense() {
	return (
		<FormDialog
			trigger={
				<Button>
					<PlusIcon aria-hidden />
					Nova despesa
				</Button>
			}
			title="Nova despesa"
		>
			{(onDone) => <ExpenseForm onDone={onDone} />}
		</FormDialog>
	);
}

interface Values {
	description: string;
	amount: string;
	spentOn: string;
	client: ComboboxOption | null;
	legalCase: ComboboxOption | null;
	reimbursable: boolean;
}

function ExpenseForm({ onDone }: { onDone: () => void }) {
	const { error, submit } = useFormAction(onDone);
	const today = todayInOffice();
	const defaultValues: Values = {
		description: "",
		amount: "",
		spentOn: today,
		client: null,
		legalCase: null,
		reimbursable: false,
	};
	const form = useAppForm({
		defaultValues,
		validationLogic: revalidateLogic(),
		validators: {
			onDynamic: z
				.object({
					description: z
						.string()
						.trim()
						.min(2, "Diga com o que foi a despesa.")
						.max(200, "Escreva no máximo 200 letras."),
					amount: moneyText,
					spentOn: z.iso
						.date("Informe o dia da despesa.")
						.refine((date) => date <= today, "O dia não pode ser no futuro."),
					client: z.custom<ComboboxOption | null>(),
					legalCase: z.custom<ComboboxOption | null>(),
					reimbursable: z.boolean(),
				})
				.refine(({ reimbursable, client }) => !reimbursable || client, {
					path: ["client"],
					message: "Escolha o cliente que vai reembolsar.",
					// Junto com os outros erros, não só depois de corrigidos.
					when: () => true,
				}),
		},
		onSubmit: ({ value }) =>
			submit(
				() =>
					unwrap(
						api.POST("/finance/expenses", {
							body: {
								description: value.description.trim(),
								amountCents: centsOf(value.amount),
								spentOn: value.spentOn,
								clientId: value.client?.value ?? null,
								caseId: value.legalCase?.value ?? null,
								reimbursable: value.reimbursable,
							},
						}),
					),
				"Despesa registrada.",
			),
	});
	const clients = useClientOptions();
	const clientId = useStore(form.store, ({ values }) => values.client?.value);
	const cases = useCaseOptions(clientId);
	return (
		<form.AppForm>
			<form.Form>
				{error && (
					<Notice tone="danger" title="A despesa não foi confirmada">
						{error}
					</Notice>
				)}
				<form.AppField name="description">
					{(field) => (
						<field.TextField label="Despesa" placeholder="Custas iniciais" />
					)}
				</form.AppField>
				<div className="grid gap-5 sm:grid-cols-2">
					<form.AppField name="amount">
						{(field) => (
							<field.TextField
								label="Valor (R$)"
								inputMode="decimal"
								autoComplete="off"
								placeholder="0,00"
								hint={moneyHint(field.state.value)}
							/>
						)}
					</form.AppField>
					<form.AppField name="spentOn">
						{(field) => <field.DateField label="Dia" max={today} />}
					</form.AppField>
				</div>
				<form.AppField
					name="client"
					listeners={{
						onChange: () => form.setFieldValue("legalCase", null),
					}}
				>
					{(field) => (
						<field.ComboboxField label="Cliente" optional {...clients} />
					)}
				</form.AppField>
				{clientId && (
					<form.AppField name="legalCase">
						{(field) => (
							<field.ComboboxField label="Caso" optional {...cases} />
						)}
					</form.AppField>
				)}
				<form.AppField name="reimbursable">
					{(field) => <field.CheckboxField label="O cliente vai reembolsar" />}
				</form.AppField>
				<DialogFooter>
					<DialogClose render={<Button variant="outline">Cancelar</Button>} />
					<form.SubmitButton>Registrar despesa</form.SubmitButton>
				</DialogFooter>
			</form.Form>
		</form.AppForm>
	);
}
