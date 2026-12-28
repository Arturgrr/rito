import { Button } from "@rito/ui/components/button";
import {
	Dialog,
	DialogClose,
	DialogContent,
	DialogFooter,
} from "@rito/ui/components/dialog";
import { Notice } from "@rito/ui/components/notice";
import { z } from "zod";
import { revalidateLogic, useAppForm } from "@/components/form.tsx";
import { api, unwrap } from "@/lib/api.ts";
import { formatMoney } from "@/lib/format.ts";
import type { AgreementInstallment } from "../-queries.ts";
import { useFormAction } from "../-use-form-action.ts";

interface Props {
	installment: AgreementInstallment;
	open: boolean;
	onClose: () => void;
}

export function DueDateDialog({ installment, open, onClose }: Props) {
	return (
		<Dialog open={open} onOpenChange={(next) => next || onClose()}>
			<DialogContent
				title="Mudar vencimento"
				description={installment.description}
			>
				<DueDateForm installment={installment} onClose={onClose} />
			</DialogContent>
		</Dialog>
	);
}

function DueDateForm({
	installment: { id, dueOn },
	onClose,
}: Omit<Props, "open">) {
	const { error, submit } = useFormAction(onClose);
	const form = useAppForm({
		defaultValues: { dueOn },
		validationLogic: revalidateLogic(),
		validators: {
			onDynamic: z.object({ dueOn: z.iso.date("Informe a nova data.") }),
		},
		async onSubmit({ value }) {
			await submit(
				() =>
					unwrap(
						api.POST("/finance/installments/{id}/due-date", {
							params: { path: { id } },
							body: value,
						}),
					),
				"Vencimento alterado.",
			);
		},
	});
	return (
		<form.AppForm>
			<form.Form>
				{error && <Notice tone="danger">{error}</Notice>}
				<form.AppField name="dueOn">
					{(field) => (
						<field.DateField
							label="Novo vencimento"
							hint="Só esta parcela muda. As outras continuam como estão."
						/>
					)}
				</form.AppField>
				<DialogFooter>
					<DialogClose render={<Button variant="outline">Cancelar</Button>} />
					<form.SubmitButton>Mudar vencimento</form.SubmitButton>
				</DialogFooter>
			</form.Form>
		</form.AppForm>
	);
}

export function CancelDialog({ installment, open, onClose }: Props) {
	return (
		<Dialog open={open} onOpenChange={(next) => next || onClose()}>
			<DialogContent
				title={`Deixar de cobrar ${formatMoney(installment.openCents)}?`}
				description="A parcela sai do que há para receber. Não dá para reabrir depois."
			>
				<CancelForm installment={installment} onClose={onClose} />
			</DialogContent>
		</Dialog>
	);
}

function CancelForm({ installment: { id }, onClose }: Omit<Props, "open">) {
	const { error, submit } = useFormAction(onClose);
	const form = useAppForm({
		defaultValues: { reason: "" },
		validationLogic: revalidateLogic(),
		validators: {
			onDynamic: z.object({
				reason: z
					.string()
					.trim()
					.min(3, "Escreva o motivo.")
					.max(500, "Escreva no máximo 500 letras."),
			}),
		},
		async onSubmit({ value }) {
			await submit(
				() =>
					unwrap(
						api.POST("/finance/installments/{id}/cancel", {
							params: { path: { id } },
							body: { reason: value.reason.trim() },
						}),
					),
				"Parcela cancelada.",
			);
		},
	});
	return (
		<form.AppForm>
			<form.Form>
				{error && <Notice tone="danger">{error}</Notice>}
				<form.AppField name="reason">
					{(field) => <field.TextareaField label="Motivo" rows={3} />}
				</form.AppField>
				<DialogFooter>
					<DialogClose render={<Button variant="outline">Voltar</Button>} />
					<form.SubmitButton variant="destructive">
						Deixar de cobrar
					</form.SubmitButton>
				</DialogFooter>
			</form.Form>
		</form.AppForm>
	);
}
