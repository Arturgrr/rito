import { Button } from "@rito/ui/components/button";
import { DialogClose, DialogFooter } from "@rito/ui/components/dialog";
import { Notice } from "@rito/ui/components/notice";
import { addMonths } from "@rito/ui/lib/civil-date";
import { z } from "zod";
import { revalidateLogic, useAppForm } from "@/components/form.tsx";
import { api, unwrap } from "@/lib/api.ts";
import { formatMoney, todayInOffice } from "@/lib/format.ts";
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
	const { error, submit } = useFormAction(onDone);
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
				{error && <Notice tone="danger">{error}</Notice>}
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
	const { error, submit } = useFormAction(onDone);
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
							body: { baseCents: centsOf(value.base), dueOn: value.dueOn },
						}),
					),
				"Honorários de êxito lançados.",
			),
	});
	return (
		<form.AppForm>
			<form.Form>
				{error && <Notice tone="danger">{error}</Notice>}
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

function CloseForm({
	agreement: { id, installments },
	onDone,
}: {
	agreement: Agreement;
	onDone: () => void;
}) {
	const { error, submit } = useFormAction(onDone);
	const today = todayInOffice();
	const latest = addMonths(today, 12);
	const form = useAppForm({
		defaultValues: { endsOn: today, reason: "" },
		validationLogic: revalidateLogic(),
		validators: {
			onDynamic: z.object({
				endsOn: z.iso
					.date("Informe o último dia do contrato.")
					.refine(
						(date) => date <= latest,
						"Encerre com no máximo um ano de antecedência.",
					),
				reason: z
					.string()
					.trim()
					.max(500, "Escreva no máximo 500 letras.")
					.refine(
						(text) => text === "" || text.length >= 3,
						"Escreva um pouco mais ou deixe em branco.",
					),
			}),
		},
		onSubmit: ({ value }) =>
			submit(
				() =>
					unwrap(
						api.POST("/finance/agreements/{id}/close", {
							params: { path: { id } },
							body: {
								endsOn: value.endsOn,
								reason: value.reason.trim() || null,
							},
						}),
					),
				"Contrato encerrado.",
			),
	});
	return (
		<form.AppForm>
			<form.Form>
				{error && <Notice tone="danger">{error}</Notice>}
				<form.AppField name="endsOn">
					{(field) => (
						<field.DateField label="Último dia do contrato" max={latest} />
					)}
				</form.AppField>
				<form.Subscribe selector={({ values }) => values.endsOn}>
					{(endsOn) => endsOn && <Dropped {...{ installments, endsOn }} />}
				</form.Subscribe>
				<form.AppField name="reason">
					{(field) => <field.TextField label="Motivo" optional />}
				</form.AppField>
				<DialogFooter>
					<DialogClose render={<Button variant="outline">Cancelar</Button>} />
					<form.SubmitButton variant="destructive">
						Encerrar contrato
					</form.SubmitButton>
				</DialogFooter>
			</form.Form>
		</form.AppForm>
	);
}

/** O que se perde e o que continua devido, com os números, antes de confirmar. */
function Dropped({
	installments,
	endsOn,
}: {
	installments: Agreement["installments"];
	endsOn: string;
}) {
	const open = installments.filter(({ openCents }) => openCents > 0);
	const dropped = open.filter(({ dueOn }) => dueOn > endsOn);
	const kept = open.filter(({ dueOn }) => dueOn <= endsOn);
	const total = (items: typeof open) =>
		formatMoney(items.reduce((sum, { openCents }) => sum + openCents, 0));
	return (
		<Notice tone="warning" title="Não dá para reabrir o contrato depois">
			{dropped.length > 0 && (
				<p>
					{dropped.length === 1
						? "1 parcela que vence depois desse dia deixa"
						: `${dropped.length} parcelas que vencem depois desse dia deixam`}{" "}
					de ser cobrada{dropped.length > 1 && "s"}: {total(dropped)}.
				</p>
			)}
			{kept.length > 0 && (
				<p>
					{kept.length === 1
						? "1 parcela que vence até esse dia continua"
						: `${kept.length} parcelas que vencem até esse dia continuam`}{" "}
					em aberto: {total(kept)}.
				</p>
			)}
		</Notice>
	);
}
