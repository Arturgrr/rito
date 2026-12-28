import { Button } from "@rito/ui/components/button";
import { DialogClose, DialogFooter } from "@rito/ui/components/dialog";
import { Notice } from "@rito/ui/components/notice";
import { useState } from "react";
import { z } from "zod";
import { revalidateLogic, useAppForm } from "@/components/form.tsx";
import { api, unwrap } from "@/lib/api.ts";
import { formatMoney, todayInOffice } from "@/lib/format.ts";
import { FormDialog } from "./-form-dialog.tsx";
import { isMethod, METHODS } from "./-labels.ts";
import { centsOf, moneyInputValue, moneyText, toCents } from "./-money.ts";
import type { AgreementInstallment } from "./-queries.ts";
import { useFormAction } from "./-use-form-action.ts";

type Payable = Pick<AgreementInstallment, "id" | "description" | "openCents">;

export function PaymentDialog({
	installment,
	clientName,
}: {
	installment: Payable;
	clientName: string | null;
}) {
	return (
		<FormDialog
			trigger={
				<Button
					variant="outline"
					size="sm"
					aria-label={`Registrar pagamento de ${installment.description}`}
				>
					Registrar pagamento
				</Button>
			}
			title="Registrar pagamento"
			description={[clientName, installment.description]
				.filter(Boolean)
				.join(" · ")}
		>
			{(onDone) => <PaymentForm installment={installment} onDone={onDone} />}
		</FormDialog>
	);
}

function PaymentForm({
	installment: { id, openCents },
	onDone,
}: {
	installment: Payable;
	onDone: () => void;
}) {
	const action = useFormAction(onDone);
	// Uma chave por janela aberta: se a resposta se perder, tentar de novo não paga duas vezes.
	const [idempotencyKey] = useState(() => crypto.randomUUID());
	const today = todayInOffice();
	const form = useAppForm({
		defaultValues: {
			amount: moneyInputValue(openCents),
			receivedOn: today,
			method: "pix" as string | null,
			notes: "",
		},
		validationLogic: revalidateLogic(),
		validators: {
			onDynamic: z.object({
				amount: moneyText.refine(
					(text) => (toCents(text) ?? 0) <= openCents,
					`O valor passa do que falta receber: ${formatMoney(openCents)}.`,
				),
				receivedOn: z.iso
					.date("Informe o dia em que o dinheiro entrou.")
					.refine((date) => date <= today, "O dia não pode ser no futuro."),
				method: z.string().refine(isMethod, "Escolha a forma de pagamento."),
				notes: z.string().max(2000, "Escreva no máximo 2.000 letras."),
			}),
		},
		async onSubmit({ value }) {
			const { method } = value;
			if (!isMethod(method)) return;
			await action.submit(
				() =>
					unwrap(
						api.POST("/finance/installments/{id}/payments", {
							params: { path: { id } },
							body: {
								idempotencyKey,
								amountCents: centsOf(value.amount),
								receivedOn: value.receivedOn,
								method,
								notes: value.notes.trim() || null,
							},
						}),
					),
				"Pagamento registrado.",
			);
		},
	});
	return (
		<form.AppForm>
			<form.Form>
				{action.error && (
					<Notice tone="danger" title="O pagamento não foi confirmado">
						{action.error}
					</Notice>
				)}
				<form.AppField name="amount">
					{(field) => {
						const cents = toCents(field.state.value);
						const left = cents === null ? 0 : openCents - cents;
						return (
							<field.TextField
								label="Valor recebido (R$)"
								inputMode="decimal"
								autoComplete="off"
								hint={
									left > 0
										? `Pagamento parcial de ${formatMoney(openCents - left)}. Ficam faltando ${formatMoney(left)}.`
										: `Falta receber ${formatMoney(openCents)}.`
								}
							/>
						);
					}}
				</form.AppField>
				<div className="grid gap-5 sm:grid-cols-2">
					<form.AppField name="receivedOn">
						{(field) => <field.DateField label="Recebido em" max={today} />}
					</form.AppField>
					<form.AppField name="method">
						{(field) => <field.SelectField label="Forma" options={METHODS} />}
					</form.AppField>
				</div>
				<form.AppField name="notes">
					{(field) => <field.TextField label="Observação" optional />}
				</form.AppField>
				<DialogFooter>
					<DialogClose render={<Button variant="outline">Cancelar</Button>} />
					<form.SubmitButton>Registrar pagamento</form.SubmitButton>
				</DialogFooter>
			</form.Form>
		</form.AppForm>
	);
}
