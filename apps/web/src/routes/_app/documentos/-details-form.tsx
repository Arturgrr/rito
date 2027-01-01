import { Button } from "@rito/ui/components/button";
import type { ComboboxOption } from "@rito/ui/components/combobox";
import { DialogClose, DialogFooter } from "@rito/ui/components/dialog";
import { Notice } from "@rito/ui/components/notice";
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { z } from "zod";
import { ErrorNotice } from "@/components/error-notice.tsx";
import { revalidateLogic, useAppForm } from "@/components/form.tsx";
import { api, errorMessage, unwrap } from "@/lib/api.ts";
import {
	caseSummaryQuery,
	useCaseOptions,
	useClientOptions,
} from "@/lib/case-client.ts";
import { formatCnj } from "@/lib/format.ts";
import { isKind, KINDS } from "./-labels.ts";
import { type DocumentKind, templatesQuery } from "./-queries.ts";

const option = z.object({ value: z.string(), label: z.string() }).nullable();
const schema = z.object({
	templateId: z.string(),
	title: z.string().trim().min(3, "Dê um título ao documento.").max(200),
	kind: z
		.string()
		.nullable()
		.refine((value) => isKind(value), "Escolha o tipo."),
	case: option,
	client: option,
	caseClientId: z.string(),
	proceedingId: z.string(),
	oabRegistrationId: z.string(),
});

export interface DetailsInput {
	title: string;
	kind: DocumentKind;
	caseId: string | null;
	clientId: string | null;
	proceedingId: string | null;
	oabRegistrationId: string | null;
}

export interface DetailsInitial {
	title: string;
	kind: DocumentKind | null;
	case: ComboboxOption | null;
	client: ComboboxOption | null;
	proceedingId: string | null;
	oabRegistrationId: string | null;
}

/** Título, tipo e de quem é o documento. Serve para criar (`withTemplate`) e para corrigir depois. */
export function DetailsForm({
	initial,
	withTemplate = false,
	submitLabel,
	error,
	onSubmit,
}: {
	initial: DetailsInitial;
	withTemplate?: boolean;
	submitLabel: string;
	error: unknown;
	onSubmit: (
		details: DetailsInput,
		templateId: string | null,
	) => Promise<unknown>;
}) {
	const templates = useQuery({ ...templatesQuery, enabled: withTemplate });
	const oabs = useQuery({
		queryKey: ["identity", "oab-registrations"],
		queryFn: ({ signal }) =>
			unwrap(api.GET("/identity/oab-registrations", { signal })),
	});
	const cases = useCaseOptions();
	const clients = useClientOptions();
	const form = useAppForm({
		defaultValues: {
			templateId: "",
			title: initial.title,
			kind: initial.kind as string | null,
			case: initial.case,
			client: initial.client,
			caseClientId: initial.client?.value ?? "",
			proceedingId: initial.proceedingId ?? "",
			oabRegistrationId: initial.oabRegistrationId ?? "",
		},
		validationLogic: revalidateLogic(),
		validators: { onDynamic: schema },
		onSubmit: ({ value }) => {
			if (!isKind(value.kind)) return;
			return onSubmit(
				{
					title: value.title.trim(),
					kind: value.kind,
					caseId: value.case?.value ?? null,
					clientId:
						(value.case ? value.caseClientId : value.client?.value) || null,
					proceedingId: (value.case && value.proceedingId) || null,
					oabRegistrationId: value.oabRegistrationId || null,
				},
				value.templateId || null,
			);
		},
	});

	return (
		<form.AppForm>
			<form.Form>
				<ErrorNotice error={error} />
				{withTemplate && (
					<>
						<form.AppField
							name="templateId"
							listeners={{
								onChange: ({ value }) => {
									const template = templates.data?.find(
										({ id }) => id === value,
									);
									if (!template) return;
									form.setFieldValue("kind", template.kind);
									if (form.getFieldValue("title").trim() === "") {
										form.setFieldValue("title", template.name);
									}
								},
							}}
						>
							{(field) => (
								<field.SelectField
									label="Modelo"
									placeholder="Em branco"
									options={[
										{ value: "", label: "Em branco" },
										...(templates.data ?? []).map(({ id, name }) => ({
											value: id,
											label: name,
										})),
									]}
								/>
							)}
						</form.AppField>
						{templates.isError && (
							<Notice tone="warning">
								Não deu para carregar os modelos:{" "}
								{errorMessage(templates.error)}
							</Notice>
						)}
					</>
				)}
				<form.AppField name="title">
					{(field) => <field.TextField label="Título" autoComplete="off" />}
				</form.AppField>
				<form.AppField name="kind">
					{(field) => <field.SelectField label="Tipo" options={KINDS} />}
				</form.AppField>
				<form.AppField
					name="case"
					listeners={{
						onChange: () => {
							form.setFieldValue("caseClientId", "");
							form.setFieldValue("proceedingId", "");
						},
					}}
				>
					{(field) => <field.ComboboxField label="Caso" optional {...cases} />}
				</form.AppField>
				<form.Subscribe selector={({ values }) => values.case?.value}>
					{(caseId) =>
						caseId ? (
							<CaseChoices caseId={caseId}>
								{({ clientOptions, proceedingOptions }) => (
									<>
										{clientOptions.length > 1 && (
											<form.AppField name="caseClientId">
												{(field) => (
													<field.SelectField
														label="Cliente do documento"
														hint="Este caso tem mais de um cliente."
														options={clientOptions}
													/>
												)}
											</form.AppField>
										)}
										{proceedingOptions.length > 1 && (
											<form.AppField name="proceedingId">
												{(field) => (
													<field.SelectField
														label="Processo"
														hint="Este caso tem mais de um processo."
														options={proceedingOptions}
													/>
												)}
											</form.AppField>
										)}
									</>
								)}
							</CaseChoices>
						) : (
							<form.AppField name="client">
								{(field) => (
									<field.ComboboxField label="Cliente" optional {...clients} />
								)}
							</form.AppField>
						)
					}
				</form.Subscribe>
				{(oabs.data?.length ?? 0) > 1 && (
					<form.AppField name="oabRegistrationId">
						{(field) => (
							<field.SelectField
								label="Quem assina"
								options={(oabs.data ?? []).map((oab) => ({
									value: oab.id,
									label: `${oab.lawyerName}, OAB/${oab.state} ${oab.number}`,
								}))}
							/>
						)}
					</form.AppField>
				)}
				<DialogFooter>
					<DialogClose render={<Button variant="outline">Cancelar</Button>} />
					<form.SubmitButton>{submitLabel}</form.SubmitButton>
				</DialogFooter>
			</form.Form>
		</form.AppForm>
	);
}

/** Só pergunta quando há dúvida: com um cliente ou processo só, a API já sabe qual é. */
function CaseChoices({
	caseId,
	children,
}: {
	caseId: string;
	children: (choices: {
		clientOptions: { value: string; label: string }[];
		proceedingOptions: { value: string; label: string }[];
	}) => ReactNode;
}) {
	const query = useQuery(caseSummaryQuery(caseId));
	if (query.isError) {
		return (
			<Notice tone="warning">
				Não deu para ler os clientes e processos deste caso. Se houver mais de
				um, escolha depois em “Dados do documento”.
			</Notice>
		);
	}
	return children({
		clientOptions: (query.data?.clients ?? []).map(({ id, name }) => ({
			value: id,
			label: name ?? "Nome indisponível agora",
		})),
		proceedingOptions: (query.data?.proceedings ?? []).map((item) => ({
			value: item.id,
			label: formatCnj(item.cnjNumber),
		})),
	});
}
