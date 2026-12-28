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
import { revalidateLogic, useAppForm } from "@/components/form.tsx";
import { MaskedField } from "@/components/masked-field.tsx";
import { api, errorMessage, unwrap } from "@/lib/api.ts";
import { formatCnj, todayInOffice } from "@/lib/format.ts";
import { normalizeTime } from "@/lib/masks.ts";
import {
	type MovementValues,
	movementBody,
	movementSchema,
} from "../-movement-values.ts";
import { casesKey, type Proceeding } from "../-queries.ts";

/** Para o que a pessoa viu no site do tribunal e o DataJud ainda não trouxe. */
export function AddMovement({
	proceedings,
}: {
	proceedings: readonly Proceeding[];
}) {
	const [open, setOpen] = useState(false);
	return (
		<Dialog open={open} onOpenChange={setOpen}>
			<DialogTrigger
				render={
					<Button variant="outline">
						<PlusIcon aria-hidden />
						Registrar andamento
					</Button>
				}
			/>
			<DialogContent
				title="Registrar andamento"
				description="Fica só no histórico: não cria prazo. Depois de salvo, não pode ser alterado nem apagado."
			>
				<MovementForm proceedings={proceedings} onDone={() => setOpen(false)} />
			</DialogContent>
		</Dialog>
	);
}

function MovementForm({
	proceedings,
	onDone,
}: {
	proceedings: readonly Proceeding[];
	onDone: () => void;
}) {
	const queryClient = useQueryClient();
	const add = useMutation({
		meta: { inlineError: true },
		mutationFn: (values: MovementValues) => {
			if (!values.proceedingId) throw new Error("proceeding was not validated");
			return unwrap(
				api.POST("/cases/proceedings/{id}/movements", {
					params: { path: { id: values.proceedingId } },
					body: movementBody(values),
				}),
			);
		},
		async onSuccess() {
			await queryClient.invalidateQueries({ queryKey: casesKey });
			toast.success("Andamento registrado.");
			onDone();
		},
	});
	const defaultValues: MovementValues = {
		proceedingId:
			proceedings.length === 1 ? (proceedings[0]?.id ?? null) : null,
		date: todayInOffice(),
		time: "",
		title: "",
		detail: "",
	};
	const form = useAppForm({
		defaultValues,
		validationLogic: revalidateLogic(),
		validators: { onDynamic: movementSchema },
		onSubmit: ({ value }) => add.mutateAsync(value),
	});
	return (
		<form.AppForm>
			<form.Form>
				{add.isError && (
					<Notice tone="danger">{errorMessage(add.error)}</Notice>
				)}
				{proceedings.length > 1 && (
					<form.AppField name="proceedingId">
						{(field) => (
							<field.SelectField
								label="Processo"
								options={proceedings.map(({ id, cnjNumber }) => ({
									value: id,
									label: formatCnj(cnjNumber),
								}))}
							/>
						)}
					</form.AppField>
				)}
				<form.AppField name="title">
					{(field) => (
						<field.TextField
							label="Andamento"
							placeholder="Ex.: Juntada de petição"
							autoComplete="off"
						/>
					)}
				</form.AppField>
				<div className="grid gap-5 sm:grid-cols-2">
					<form.AppField name="date">
						{(field) => <field.DateField label="Dia" />}
					</form.AppField>
					<form.AppField name="time">
						{(field) => (
							<MaskedField
								field={field}
								mask={normalizeTime}
								maskOnBlurOnly
								label="Hora"
								placeholder="hh:mm"
								inputMode="numeric"
								optional
							/>
						)}
					</form.AppField>
				</div>
				<form.AppField name="detail">
					{(field) => <field.TextareaField label="Detalhes" optional />}
				</form.AppField>
				<DialogFooter>
					<DialogClose render={<Button variant="outline">Cancelar</Button>} />
					<form.SubmitButton>Registrar andamento</form.SubmitButton>
				</DialogFooter>
			</form.Form>
		</form.AppForm>
	);
}
