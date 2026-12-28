import { Card } from "@rito/ui/components/card";
import { Notice } from "@rito/ui/components/notice";
import { PageHeader } from "@rito/ui/components/page-header";
import { RadioGroup } from "@rito/ui/components/radio-group";
import { toast } from "@rito/ui/components/toast";
import { useStore } from "@tanstack/react-form";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { z } from "zod";
import { revalidateLogic, useAppForm } from "@/components/form.tsx";
import { QueryView } from "@/components/query-view.tsx";
import { UnsavedGuard } from "@/components/unsaved-guard.tsx";
import { api, errorMessage, unwrap } from "@/lib/api.ts";
import {
	caseSummaryQuery,
	useCaseOptions,
	useClientOptions,
} from "@/lib/case-client.ts";
import { BackToOrigin, useOrigin } from "../../-came-from.tsx";
import { moneyHint } from "../-money.ts";
import { financeKey } from "../-queries.ts";
import { useSubmissionKey } from "../-use-submission-key.ts";
import { PlanPreview } from "./-plan-preview.tsx";
import {
	type AgreementValues,
	agreementValues,
	type CaseParties,
	forCase,
	termsOf,
} from "./-terms.ts";

export const Route = createFileRoute("/_app/financeiro/contratos/novo")({
	head: () => ({ meta: [{ title: "Novo contrato de honorários · Rito" }] }),
	validateSearch: z.object({
		/** Contrato pedido na tela de um caso: cliente e caso já vêm escolhidos. */
		caso: z.uuid().optional().catch(undefined),
	}),
	component: NewAgreementPage,
});

const KINDS = [
	{ value: "fixed", label: "Valor fixo, pago de uma vez" },
	{ value: "installments", label: "Valor fixo, parcelado" },
	{ value: "monthly", label: "Mensalidade" },
	{
		value: "success_fee",
		label: "Êxito",
		description: "Um percentual do que o cliente ganhar",
	},
] as const;

const EMPTY: AgreementValues = {
	client: null,
	legalCase: null,
	description: "",
	notes: "",
	kind: "fixed",
	amount: "",
	count: "",
	percent: "",
	firstDueOn: "",
	endsOn: "",
};

function NewAgreementPage() {
	const { caso } = Route.useSearch();
	const origin = useOrigin({ to: "/financeiro/contratos", label: "Contratos" });
	const legalCase = useQuery({
		...caseSummaryQuery(caso ?? ""),
		enabled: caso !== undefined,
	});
	return (
		<>
			<BackToOrigin {...origin} />
			<PageHeader title="Novo contrato de honorários" />
			{caso ? (
				<QueryView query={legalCase}>
					{(data) => <NewAgreement key={caso} legalCase={data} />}
				</QueryView>
			) : (
				<NewAgreement legalCase={null} />
			)}
		</>
	);
}

function NewAgreement({ legalCase }: { legalCase: CaseParties | null }) {
	const [prefilled] = useState(() => legalCase && forCase(legalCase));
	const idempotencyKey = useSubmissionKey();
	const navigate = Route.useNavigate();
	const queryClient = useQueryClient();
	const create = useMutation({
		meta: { inlineError: true },
		mutationFn: (value: AgreementValues) => {
			if (!value.client) throw new Error("client was not validated");
			return unwrap(
				api.POST("/finance/agreements", {
					body: {
						idempotencyKey,
						clientId: value.client.value,
						caseId: value.legalCase?.value ?? null,
						description: value.description.trim(),
						notes: value.notes.trim() || null,
						terms: termsOf(value),
					},
				}),
			);
		},
		onSettled: () => queryClient.invalidateQueries({ queryKey: financeKey }),
	});
	const form = useAppForm({
		defaultValues: { ...EMPTY, ...prefilled?.values },
		validationLogic: revalidateLogic(),
		validators: { onDynamic: agreementValues },
		async onSubmit({ value }) {
			const { id } = await create.mutateAsync(value);
			toast.success("Contrato criado.");
			await navigate({
				to: "/financeiro/contratos/$id",
				params: { id },
				replace: true,
				ignoreBlocker: true,
			});
		},
	});
	const clients = useClientOptions();
	const clientId = useStore(form.store, ({ values }) => values.client?.value);
	const cases = useCaseOptions(clientId);

	return (
		<>
			<UnsavedGuard hasChanges={() => !form.state.isDefaultValue} />
			<form.AppForm>
				<form.Form className="max-w-2xl space-y-6">
					<Card>
						<form.AppField
							name="client"
							listeners={{
								onChange: ({ value }) =>
									form.setFieldValue(
										"legalCase",
										prefilled?.caseOf(value) ?? null,
									),
							}}
						>
							{(field) => (
								<field.ComboboxField
									label="Cliente"
									hint={prefilled?.clientHint}
									{...clients}
								/>
							)}
						</form.AppField>
						{clientId && (
							<form.AppField name="legalCase">
								{(field) => (
									<field.ComboboxField label="Caso" optional {...cases} />
								)}
							</form.AppField>
						)}
						<form.AppField name="description">
							{(field) => (
								<field.TextField
									label="Honorários de quê"
									placeholder="Ação de cobrança"
								/>
							)}
						</form.AppField>
						<form.Field name="kind">
							{(field) => (
								<div>
									<p aria-hidden className="font-medium">
										Como o cliente vai pagar
									</p>
									{/* Sem `Field`: ele daria o mesmo nome às quatro opções no leitor de tela. */}
									<RadioGroup
										aria-label="Como o cliente vai pagar"
										options={KINDS}
										value={field.state.value}
										onValueChange={field.handleChange}
									/>
								</div>
							)}
						</form.Field>
						<form.Subscribe selector={({ values }) => values.kind}>
							{(kind) =>
								kind === "success_fee" ? (
									<form.AppField name="percent">
										{(field) => (
											<field.TextField
												label="Percentual (%)"
												inputMode="decimal"
												autoComplete="off"
												className="sm:max-w-48"
											/>
										)}
									</form.AppField>
								) : (
									<div className="grid gap-5 sm:grid-cols-2">
										<form.AppField name="amount">
											{(field) => (
												<field.TextField
													label={
														kind === "monthly"
															? "Valor de cada mês (R$)"
															: "Valor total (R$)"
													}
													inputMode="decimal"
													autoComplete="off"
													placeholder="0,00"
													hint={moneyHint(field.state.value)}
												/>
											)}
										</form.AppField>
										{kind === "installments" && (
											<form.AppField name="count">
												{(field) => (
													<field.TextField
														label="Número de parcelas"
														inputMode="numeric"
														autoComplete="off"
													/>
												)}
											</form.AppField>
										)}
										<form.AppField name="firstDueOn">
											{(field) => (
												<field.DateField
													label={
														kind === "fixed"
															? "Vencimento"
															: "Primeiro vencimento"
													}
												/>
											)}
										</form.AppField>
										{kind === "monthly" && (
											<form.AppField name="endsOn">
												{(field) => (
													<field.DateField label="Termina em" optional />
												)}
											</form.AppField>
										)}
									</div>
								)
							}
						</form.Subscribe>
						<form.AppField name="notes">
							{(field) => (
								<field.TextareaField label="Observação" optional rows={3} />
							)}
						</form.AppField>
					</Card>
					<Card>
						<form.Subscribe selector={({ values }) => values}>
							{(values) => <PlanPreview values={values} />}
						</form.Subscribe>
					</Card>
					{create.isError && (
						<Notice tone="danger" title="O contrato não foi criado">
							{errorMessage(create.error)}
						</Notice>
					)}
					<form.SubmitButton>Criar contrato</form.SubmitButton>
				</form.Form>
			</form.AppForm>
		</>
	);
}
