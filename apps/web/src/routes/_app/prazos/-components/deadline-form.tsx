import { Button } from "@rito/ui/components/button";
import { Card, CardHeader, CardTitle } from "@rito/ui/components/card";
import { Field } from "@rito/ui/components/field";
import { Notice } from "@rito/ui/components/notice";
import { RadioGroup } from "@rito/ui/components/radio-group";
import { useStore } from "@tanstack/react-form";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { revalidateLogic, useAppForm } from "@/components/form.tsx";
import { QueryView } from "@/components/query-view.tsx";
import { UnsavedGuard } from "@/components/unsaved-guard.tsx";
import { useCaseOptions } from "@/lib/case-client.ts";
import { COURTS } from "@/lib/courts.ts";
import { formatCivilDate, todayInOffice } from "@/lib/format.ts";
import { describeDue, formatDayWithWeekday } from "@/lib/relative-date.ts";
import { useDebouncedValue } from "@/lib/use-debounced-value.ts";
import {
	type DeadlineFields,
	type DeadlinePayload,
	deadlineFields,
	toCalculationInput,
} from "../-deadline-values.ts";
import {
	type CalculationInput,
	type Computation,
	calculateQuery,
	type StoredCalculation,
} from "../-queries.ts";
import { CalculationMemory } from "./calculation-memory.tsx";
import { PossibleDates } from "./possible-dates.tsx";
import { Warnings } from "./warnings.tsx";

/** Criação e alteração de prazo. Na conta, o que se salva é exatamente a data que está na tela. */
export function DeadlineForm({
	initial,
	currentDueOn,
	doubt = null,
	onSubmit,
	onCancel,
	children,
}: {
	initial: DeadlineFields;
	/** Só ao alterar: a data de agora, que pode ser mantida. */
	currentDueOn?: string;
	/** Só ao alterar: a dúvida que a data de agora ainda tem. */
	doubt?: string | null;
	/** Se falhar, quem fez o pedido avisa e o formulário fica como estava. */
	onSubmit: (payload: DeadlinePayload) => Promise<unknown>;
	onCancel: () => void;
	/** Aviso junto do botão de salvar, onde a pessoa está olhando. */
	children?: ReactNode;
}) {
	const queryClient = useQueryClient();
	const cases = useCaseOptions();
	const [notReady, setNotReady] = useState(false);
	const form = useAppForm({
		defaultValues: initial,
		validationLogic: revalidateLogic(),
		validators: { onDynamic: deadlineFields },
		async onSubmit({ value }) {
			const values = deadlineFields.parse(value);
			const payload: DeadlinePayload = {
				title: values.title,
				notes: values.notes || null,
				caseId: values.case?.value ?? null,
				reason: values.reason || null,
			};
			if (values.mode === "date") payload.dueOn = values.dueOn;
			if (values.mode === "calculate") {
				const calculation = toCalculationInput(values);
				const result =
					calculation &&
					queryClient.getQueryData(calculateQuery(calculation).queryKey);
				if (!result) return setNotReady(true);
				payload.calculation = calculation;
				if (values.counting !== initial.counting) {
					payload.countingConfirmed = true;
				}
				payload.dueOn = values.otherDate ? values.dueOn : result.dueOn;
			}
			setNotReady(false);
			try {
				await onSubmit(payload);
			} catch {
				// Já avisado por quem fez o pedido. O que foi digitado continua aqui.
			}
		},
	});
	const values = useStore(form.store, (state) => state.values);
	const askCounting = initial.counting === "";
	const calculation =
		values.mode === "calculate" ? toCalculationInput(values) : null;

	return (
		<form.AppForm>
			<UnsavedGuard
				hasChanges={() =>
					!form.state.isDefaultValue && !form.state.isSubmitting
				}
			/>
			<form.Form className="flex max-w-3xl flex-col gap-6">
				<Card>
					<form.AppField name="title">
						{(field) => (
							<field.TextField
								label="O que precisa ser feito"
								hint="Por exemplo, contestação ou recurso de apelação."
								autoComplete="off"
							/>
						)}
					</form.AppField>
					<form.AppField name="case">
						{(field) => (
							<field.ComboboxField label="Caso" optional {...cases} />
						)}
					</form.AppField>
				</Card>

				<Card>
					<CardHeader>
						<CardTitle>Vencimento</CardTitle>
					</CardHeader>
					{doubt && <Notice tone="warning">{doubt}</Notice>}
					<form.Field name="mode">
						{(field) => (
							<RadioGroup
								aria-label="Como definir o vencimento"
								value={field.state.value}
								onValueChange={field.handleChange}
								options={[
									...(currentDueOn
										? [
												{
													value: "keep" as const,
													label: doubt
														? "Não mudar agora"
														: `Manter ${formatCivilDate(currentDueOn)}`,
												},
											]
										: []),
									{
										value: "calculate",
										label: currentDueOn
											? "Refazer a conta"
											: "Calcular a partir da publicação",
									},
									{ value: "date", label: "Digitar a data" },
								]}
							/>
						)}
					</form.Field>

					{values.mode === "date" && (
						<form.AppField name="dueOn">
							{(field) => <field.DateField label="Vencimento" />}
						</form.AppField>
					)}

					{values.mode === "calculate" && (
						<>
							<form.AppField name="court">
								{(field) => (
									<field.ComboboxField label="Tribunal" options={COURTS} />
								)}
							</form.AppField>
							<form.Field name="basis">
								{(field) => (
									<Field label="Que data você tem">
										<RadioGroup
											value={field.state.value}
											onValueChange={field.handleChange}
											options={[
												{
													value: "availableOn",
													label: "Disponibilização no diário",
													description:
														"O Rito acha a publicação: o primeiro dia com expediente depois dela.",
												},
												{
													value: "publishedOn",
													label: "Publicação ou intimação",
													description: "A conta começa no dia seguinte.",
												},
											]}
										/>
									</Field>
								)}
							</form.Field>
							<form.AppField name="baseOn">
								{(field) => (
									<field.DateField
										label={
											values.basis === "availableOn"
												? "Data da disponibilização"
												: "Data da publicação ou intimação"
										}
									/>
								)}
							</form.AppField>
							<div className="grid gap-5 sm:grid-cols-[8rem_1fr]">
								<form.AppField name="days">
									{(field) => (
										<field.TextField
											label="Dias"
											inputMode="numeric"
											maxLength={4}
											autoComplete="off"
										/>
									)}
								</form.AppField>
								{!askCounting && (
									<form.AppField name="counting">
										{(field) => (
											<field.SelectField
												label="Contagem"
												options={[
													{ value: "business_days", label: "Dias úteis" },
													{ value: "calendar_days", label: "Dias corridos" },
												]}
											/>
										)}
									</form.AppField>
								)}
							</div>
							{askCounting && (
								<form.Field name="counting">
									{(field) => (
										<Field
											label="Os dias são úteis ou corridos?"
											hint="Muda o vencimento. Confira no texto da publicação."
											error={
												field.state.meta.errors.length > 0
													? "Escolha se os dias são úteis ou corridos."
													: undefined
											}
										>
											<RadioGroup
												value={field.state.value}
												onValueChange={field.handleChange}
												options={[
													{ value: "business_days", label: "Úteis" },
													{ value: "calendar_days", label: "Corridos" },
												]}
											/>
										</Field>
									)}
								</form.Field>
							)}
							<form.AppField name="doubled">
								{(field) => (
									<field.CheckboxField label="Prazo em dobro (Fazenda Pública, Ministério Público ou Defensoria)" />
								)}
							</form.AppField>
							<form.AppField name="recess">
								{(field) => (
									<field.SelectField
										label="De 20 de dezembro a 20 de janeiro"
										hint="Não fica suspenso com réu preso, Lei Maria da Penha e medidas urgentes."
										options={[
											{
												value: "auto",
												label: {
													"": "Regra comum",
													business_days: "Regra comum: fica suspenso",
													calendar_days: "Regra comum: não fica suspenso",
												}[values.counting],
											},
											{ value: "suspends", label: "O prazo fica suspenso" },
											{ value: "runs", label: "O prazo não fica suspenso" },
										]}
									/>
								)}
							</form.AppField>
							<form.AppField name="locality">
								{(field) => (
									<field.TextField
										label="Cidade da comarca"
										hint="Só para usar feriados locais que você cadastrou."
										optional
										autoComplete="off"
									/>
								)}
							</form.AppField>
							<Result
								input={calculation}
								missing={
									values.counting === ""
										? "Responda se os dias são úteis ou corridos para ver o vencimento."
										: "Preencha o tribunal, a data e os dias para ver o vencimento."
								}
							/>
							{calculation && (
								<form.AppField name="otherDate">
									{(field) => (
										<field.CheckboxField label="Usar uma data diferente da calculada" />
									)}
								</form.AppField>
							)}
							{values.otherDate && (
								<form.AppField name="dueOn">
									{(field) => <field.DateField label="Vencimento" />}
								</form.AppField>
							)}
						</>
					)}
					{currentDueOn && values.mode !== "keep" && (
						<form.AppField name="reason">
							{(field) => (
								<field.TextField
									label="Motivo da mudança"
									hint="Fica no histórico do prazo."
									optional
									autoComplete="off"
								/>
							)}
						</form.AppField>
					)}
				</Card>

				<Card>
					<form.AppField name="notes">
						{(field) => <field.TextareaField label="Anotações" optional />}
					</form.AppField>
				</Card>

				{children}
				{notReady && (
					<Notice tone="danger">
						Espere a conta aparecer antes de salvar.
					</Notice>
				)}
				<div className="flex flex-col-reverse gap-3 sm:flex-row">
					<Button variant="outline" onClick={onCancel}>
						Cancelar
					</Button>
					<SaveButton
						values={values}
						calculation={calculation}
						SubmitButton={form.SubmitButton}
					/>
				</div>
			</form.Form>
		</form.AppForm>
	);
}

/** O botão repete a data, para a pessoa não salvar uma pensando em outra. */
function SaveButton({
	values,
	calculation,
	SubmitButton,
}: {
	values: DeadlineFields;
	calculation: CalculationInput | null;
	SubmitButton: ReturnType<typeof useAppForm>["SubmitButton"];
}) {
	const result = useQuery({ ...calculateQuery(calculation), enabled: false });
	const typed = values.mode === "date" || values.otherDate;
	const dueOn =
		values.mode === "keep"
			? null
			: typed
				? values.dueOn
				: (result.data?.dueOn ?? null);
	const readable = dueOn && /^\d{4}-/.test(dueOn);
	return (
		<SubmitButton>
			{readable ? `Salvar para ${formatCivilDate(dueOn)}` : "Salvar"}
		</SubmitButton>
	);
}

function Result({
	input,
	missing,
}: {
	input: CalculationInput | null;
	missing: string;
}) {
	const key = JSON.stringify(input);
	const settled = useDebouncedValue(key);
	const current = settled === key ? input : null;
	const result = useQuery(calculateQuery(current));
	if (!input) {
		return <p className="text-muted-foreground border-t pt-5">{missing}</p>;
	}
	return (
		<section aria-live="polite" className="space-y-5 border-t pt-5">
			<QueryView query={result}>
				{(data) => <ResultView input={input} result={data} />}
			</QueryView>
		</section>
	);
}

function ResultView({
	input,
	result,
}: {
	input: CalculationInput;
	result: Computation;
}) {
	const today = todayInOffice();
	const calculation: StoredCalculation = {
		input: {
			courtCode: input.courtCode,
			availableOn: input.availableOn ?? null,
			publishedOn: input.publishedOn ?? null,
			days: input.days,
			counting: input.counting,
			doubled: input.doubled ?? false,
			recess: input.recess ?? null,
			locality: input.locality ?? null,
		},
		result,
	};
	return (
		<>
			<div>
				<h3 className="text-muted-foreground">Vence em</h3>
				<p className="text-2xl font-semibold tabular-nums">
					{formatDayWithWeekday(result.dueOn)}
				</p>
				<p className="text-muted-foreground">
					{describeDue(result.dueOn, today)}
				</p>
			</div>
			<PossibleDates
				calculation={calculation}
				alternative={result.alternative}
			/>
			{result.warnings.length > 0 && (
				<Notice tone="warning" title="Confira">
					<Warnings items={result.warnings} />
				</Notice>
			)}
			<CalculationMemory calculation={calculation} />
		</>
	);
}
