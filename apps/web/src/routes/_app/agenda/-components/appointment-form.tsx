import { Button } from "@rito/ui/components/button";
import { Field } from "@rito/ui/components/field";
import { Notice } from "@rito/ui/components/notice";
import { RadioGroup } from "@rito/ui/components/radio-group";
import { toast } from "@rito/ui/components/toast";
import { isCivilDate } from "@rito/ui/lib/civil-date";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRef } from "react";
import { revalidateLogic, useAppForm } from "@/components/form.tsx";
import { MaskedField } from "@/components/masked-field.tsx";
import { api, errorMessage, unwrap } from "@/lib/api.ts";
import { useCaseOptions } from "@/lib/case-client.ts";
import { normalizeTime } from "@/lib/masks.ts";
import {
	type AppointmentValues,
	appointmentSchema,
	detailsBody,
	endFollowing,
	type FormMode,
	lastDateFollowing,
	whenBody,
} from "../-appointment-values.ts";
import { KIND_OPTIONS } from "../-labels.ts";
import {
	type AppointmentDetail,
	agendaKey,
	appointmentQuery,
} from "../-queries.ts";
import { ConflictNotice } from "./conflict-notice.tsx";

const SUBMIT: Record<FormMode, string> = {
	create: "Agendar",
	edit: "Salvar alterações",
	reschedule: "Remarcar",
};
const DONE: Record<FormMode, string> = {
	create: "Compromisso agendado.",
	edit: "Compromisso atualizado.",
	reschedule: "Compromisso remarcado.",
};

export function AppointmentForm({
	mode,
	id,
	initial,
	onDone,
	onCancel,
}: {
	mode: FormMode;
	/** Obrigatório para editar e remarcar. */
	id?: string;
	initial: AppointmentValues;
	onDone: (saved: AppointmentDetail) => void;
	onCancel: () => void;
}) {
	const queryClient = useQueryClient();
	const cases = useCaseOptions();
	const save = useMutation({
		meta: { inlineError: true },
		mutationFn: (values: AppointmentValues) => request(mode, id, values),
		async onSuccess(saved) {
			await queryClient.invalidateQueries({ queryKey: agendaKey });
			queryClient.setQueryData(appointmentQuery(saved.id).queryKey, saved);
			toast.success(DONE[mode]);
			onDone(saved);
		},
	});
	const form = useAppForm({
		defaultValues: initial,
		validationLogic: revalidateLogic(),
		validators: { onDynamic: appointmentSchema(mode) },
		onSubmit: ({ value }) => save.mutateAsync(value),
	});
	// O último começo completo: é dele que se tira a duração quando a pessoa muda o horário.
	const lastStart = useRef(initial.start);
	const lastDay = useRef(initial.date);
	const withDetails = mode !== "reschedule";
	const withWhen = mode !== "edit";

	return (
		<form.AppForm>
			<form.Form>
				{withDetails && (
					<>
						<form.AppField name="kind">
							{(field) => (
								<Field label="Tipo">
									<RadioGroup
										className="grid grid-cols-2 gap-x-4"
										options={KIND_OPTIONS}
										value={field.state.value}
										onValueChange={field.handleChange}
									/>
								</Field>
							)}
						</form.AppField>
						<form.AppField name="title">
							{(field) => (
								<field.TextField
									label="Título"
									placeholder="Ex.: Instrução, Maria Souza"
									autoComplete="off"
								/>
							)}
						</form.AppField>
					</>
				)}
				{withWhen && (
					<form.Subscribe selector={({ values }) => values.allDay}>
						{(allDay) => (
							<>
								<form.AppField
									name="date"
									listeners={{
										onChange({ value }) {
											if (!isCivilDate(value)) return;
											const { lastDate } = form.state.values;
											if (lastDate) {
												form.setFieldValue(
													"lastDate",
													lastDateFollowing(lastDay.current, value, lastDate),
												);
											}
											lastDay.current = value;
										},
									}}
								>
									{(field) => (
										<field.DateField label={allDay ? "Primeiro dia" : "Dia"} />
									)}
								</form.AppField>
								{!allDay && (
									<div className="grid max-w-80 grid-cols-2 gap-3">
										<form.AppField
											name="start"
											listeners={{
												onBlur({ value }) {
													const { end, lastDate } = form.state.values;
													const next = endFollowing(
														lastStart.current,
														value,
														end,
													);
													// Terminando em outro dia, a hora do fim não depende da do começo.
													if (!lastDate && next !== end) {
														form.setFieldValue("end", next);
													}
													if (/\d/.test(value)) lastStart.current = value;
												},
											}}
										>
											{(field) => (
												<MaskedField
													field={field}
													mask={normalizeTime}
													maskOnBlurOnly
													label="Começa às"
													placeholder="hh:mm"
													inputMode="numeric"
												/>
											)}
										</form.AppField>
										<form.AppField name="end">
											{(field) => (
												<MaskedField
													field={field}
													mask={normalizeTime}
													maskOnBlurOnly
													label="Termina às"
													placeholder="hh:mm"
													inputMode="numeric"
												/>
											)}
										</form.AppField>
									</div>
								)}
								{(allDay || initial.lastDate !== "") && (
									<form.AppField name="lastDate">
										{(field) => (
											<field.DateField
												label={allDay ? "Último dia" : "Termina no dia"}
												hint="Deixe vazio se for um dia só."
												optional
											/>
										)}
									</form.AppField>
								)}
								<form.AppField name="allDay">
									{(field) => <field.CheckboxField label="O dia inteiro" />}
								</form.AppField>
							</>
						)}
					</form.Subscribe>
				)}
				{withWhen && (
					<form.Subscribe selector={({ values }) => values}>
						{(values) => {
							const when = whenBody(values);
							return (
								when && (
									<ConflictNotice
										when={when}
										from={values.date}
										to={values.lastDate || values.date}
										exceptId={id}
									/>
								)
							);
						}}
					</form.Subscribe>
				)}
				{mode === "reschedule" && (
					<form.AppField name="reason">
						{(field) => (
							<field.TextField
								label="Motivo"
								hint="Fica no histórico do compromisso."
								optional
								autoComplete="off"
							/>
						)}
					</form.AppField>
				)}
				{withDetails && (
					<>
						<form.AppField name="location">
							{(field) => (
								<field.TextField
									label="Local"
									placeholder="Ex.: Fórum Lafayette, sala 302"
									optional
									autoComplete="off"
								/>
							)}
						</form.AppField>
						<form.AppField name="videoUrl">
							{(field) => (
								<field.TextField
									label="Link da videochamada"
									optional
									inputMode="url"
									autoComplete="off"
								/>
							)}
						</form.AppField>
						<form.AppField name="linkedCase">
							{(field) => (
								<field.ComboboxField
									label="Caso"
									optional
									placeholder="Digite o título, o cliente ou o número"
									{...cases}
								/>
							)}
						</form.AppField>
						<form.AppField name="notes">
							{(field) => <field.TextareaField label="Observações" optional />}
						</form.AppField>
					</>
				)}
				{save.isError && (
					<Notice tone="danger">{errorMessage(save.error)}</Notice>
				)}
				<div className="flex flex-col gap-3 sm:flex-row">
					<form.SubmitButton>{SUBMIT[mode]}</form.SubmitButton>
					<Button variant="outline" onClick={onCancel}>
						Voltar sem salvar
					</Button>
				</div>
			</form.Form>
		</form.AppForm>
	);
}

function request(
	mode: FormMode,
	id: string | undefined,
	values: AppointmentValues,
): Promise<AppointmentDetail> {
	const when = whenBody(values);
	if (mode === "create" && when) {
		return unwrap(
			api.POST("/agenda/appointments", {
				body: { ...detailsBody(values), when },
			}),
		);
	}
	if (mode === "edit" && id) {
		return unwrap(
			api.PATCH("/agenda/appointments/{id}", {
				params: { path: { id } },
				body: detailsBody(values),
			}),
		);
	}
	if (mode === "reschedule" && id && when) {
		return unwrap(
			api.POST("/agenda/appointments/{id}/reschedule", {
				params: { path: { id } },
				body: { when, reason: values.reason.trim() || null },
			}),
		);
	}
	throw new Error(`appointment form cannot ${mode}`);
}
