import { Button, buttonVariants } from "@rito/ui/components/button";
import { Card } from "@rito/ui/components/card";
import type { ComboboxOption } from "@rito/ui/components/combobox";
import { Field } from "@rito/ui/components/field";
import { Notice } from "@rito/ui/components/notice";
import { RadioGroup } from "@rito/ui/components/radio-group";
import { toast } from "@rito/ui/components/toast";
import { cn } from "@rito/ui/lib/utils";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useRouter } from "@tanstack/react-router";
import { revalidateLogic, useAppForm } from "@/components/form.tsx";
import { MaskedField } from "@/components/masked-field.tsx";
import { UnsavedGuard } from "@/components/unsaved-guard.tsx";
import { api, errorMessage, unwrap } from "@/lib/api.ts";
import { maskPhone } from "@/lib/masks.ts";
import { BY_KIND, KIND_OPTIONS } from "../../clientes/-client-values.ts";
import {
	clientQuery,
	clientsKey,
	duplicatedClientId,
	fieldError,
} from "../../clientes/-queries.ts";
import {
	type CaseValues,
	caseBody,
	caseSchema,
	caseValues,
} from "../-case-values.ts";
import { AREA_OPTIONS, STATUS } from "../-labels.ts";
import { type CaseDetail, caseQuery, casesKey } from "../-queries.ts";
import { ClientsField } from "./clients-field.tsx";

const STATUS_OPTIONS = (["prospect", "active", "suspended"] as const).map(
	(value) => ({ value, label: STATUS[value].label }),
);

/** Abre um caso, com o cliente junto se ele for novo, ou altera um que já existe. */
export function CaseForm({
	current,
	client,
}: {
	current?: CaseDetail;
	/** Cliente já escolhido, quando se vem da tela dele. */
	client?: ComboboxOption;
}) {
	const queryClient = useQueryClient();
	const navigate = useNavigate();
	const router = useRouter();

	const addClient = useMutation({
		meta: { inlineError: true },
		mutationFn: (body: CaseValues["newClient"]) =>
			unwrap(api.POST("/clients/", { body })),
	});
	const save = useMutation({
		meta: { inlineError: true },
		async mutationFn(values: CaseValues) {
			const clientIds = values.clients.map(({ value }) => value);
			if (values.clientMode === "new") {
				const added = await addClient.mutateAsync(values.newClient);
				void queryClient.invalidateQueries({ queryKey: clientsKey });
				// O cadastro já valeu. Se o caso falhar agora, tentar de novo não pode criar outro.
				form.setFieldValue("clients", [
					...values.clients,
					{ value: added.id, label: added.name },
				]);
				form.setFieldValue("clientMode", "existing");
				clientIds.push(added.id);
			}
			const body = caseBody(values, clientIds);
			return current
				? unwrap(
						api.PATCH("/cases/{id}", {
							params: { path: { id: current.id } },
							body,
						}),
					)
				: unwrap(api.POST("/cases/", { body }));
		},
		async onSuccess(saved) {
			await queryClient.invalidateQueries({ queryKey: casesKey });
			queryClient.setQueryData(caseQuery(saved.id).queryKey, saved);
			toast.success(current ? "Caso atualizado." : "Caso aberto.");
			await navigate({
				to: "/casos/$id",
				params: { id: saved.id },
				replace: true,
			});
		},
	});
	const form = useAppForm({
		defaultValues: caseValues({
			...(current ? { current } : {}),
			...(client ? { client } : {}),
		}),
		validationLogic: revalidateLogic(),
		validators: { onDynamic: caseSchema },
		onSubmit: ({ value }) => save.mutateAsync(caseSchema.parse(value)),
	});

	const reuse = useMutation({
		mutationFn: (id: string) => queryClient.fetchQuery(clientQuery(id)),
		onSuccess(found) {
			form.setFieldValue("clients", (clients) => [
				...clients.filter(({ value }) => value !== found.id),
				{ value: found.id, label: found.name },
			]);
			form.setFieldValue("clientMode", "existing");
			save.reset();
		},
	});
	const duplicate = duplicatedClientId(save.error);
	const documentError = fieldError(save.error, "/document");

	return (
		<form.AppForm>
			<UnsavedGuard
				hasChanges={() =>
					!form.state.isDefaultValue && !form.state.isSubmitting
				}
			/>
			<form.Form className="flex max-w-3xl flex-col gap-6">
				<Card>
					{!current && (
						<form.AppField name="clientMode">
							{(field) => (
								<Field label="Quem é o cliente?">
									<RadioGroup
										className="flex-row flex-wrap gap-x-8"
										options={[
											{ value: "existing", label: "Já está cadastrado" },
											{ value: "new", label: "É cliente novo" },
										]}
										value={field.state.value}
										onValueChange={field.handleChange}
									/>
								</Field>
							)}
						</form.AppField>
					)}
					<form.Subscribe
						selector={({ values }) => ({
							mode: values.clientMode,
							kind: values.newClient.kind,
						})}
					>
						{({ mode, kind }) =>
							mode === "existing" ? (
								<form.AppField name="clients">
									{(field) => (
										<ClientsField
											value={field.state.value}
											onChange={field.handleChange}
											error={field.state.meta.errors[0]?.message}
										/>
									)}
								</form.AppField>
							) : (
								<div className="grid gap-5 sm:grid-cols-2">
									<form.AppField name="newClient.kind">
										{(field) => (
											<Field label="Tipo de cliente" className="sm:col-span-2">
												<RadioGroup
													className="flex-row gap-8"
													options={KIND_OPTIONS}
													value={field.state.value}
													onValueChange={field.handleChange}
												/>
											</Field>
										)}
									</form.AppField>
									<form.AppField name="newClient.name">
										{(field) => (
											<field.TextField
												label={BY_KIND[kind].name}
												autoComplete="off"
												className="sm:col-span-2"
											/>
										)}
									</form.AppField>
									<form.AppField
										name="newClient.document"
										listeners={{ onChange: () => save.reset() }}
									>
										{(field) => (
											<MaskedField
												field={field}
												mask={BY_KIND[kind].mask}
												label={BY_KIND[kind].document}
												optional
												error={documentError}
												inputMode={kind === "person" ? "numeric" : "text"}
											/>
										)}
									</form.AppField>
									<form.AppField name="newClient.phone">
										{(field) => (
											<MaskedField
												field={field}
												mask={maskPhone}
												label="Telefone"
												optional
												type="tel"
											/>
										)}
									</form.AppField>
								</div>
							)
						}
					</form.Subscribe>
				</Card>
				<Card>
					<div className="grid gap-5 sm:grid-cols-2">
						<form.AppField name="title">
							{(field) => (
								<field.TextField
									label="Título do caso"
									placeholder="Ex.: Divórcio de Maria e João"
									autoComplete="off"
									className="sm:col-span-2"
								/>
							)}
						</form.AppField>
						<form.AppField name="area">
							{(field) => (
								<field.SelectField label="Área" options={AREA_OPTIONS} />
							)}
						</form.AppField>
						{current?.status !== "closed" && (
							<form.AppField name="status">
								{(field) => (
									<field.SelectField
										label="Situação"
										options={STATUS_OPTIONS}
									/>
								)}
							</form.AppField>
						)}
						<form.AppField name="opposingParty">
							{(field) => (
								<field.TextField
									label="Parte contrária"
									optional
									autoComplete="off"
									className="sm:col-span-2"
								/>
							)}
						</form.AppField>
						<form.AppField name="description">
							{(field) => (
								<field.TextareaField
									label="Resumo"
									hint="O que aconteceu e o que o cliente quer."
									optional
									className="sm:col-span-2"
								/>
							)}
						</form.AppField>
						<form.AppField name="urgencyNotes">
							{(field) => (
								<field.TextareaField
									label="Urgência"
									hint="Aparece em destaque no alto do caso. Para data certa, cadastre um prazo."
									optional
									className="sm:col-span-2 [&_textarea]:min-h-20"
								/>
							)}
						</form.AppField>
					</div>
				</Card>
				{save.isError && (
					<Notice tone="danger">
						<p>{documentError ?? errorMessage(save.error)}</p>
						{duplicate && (
							<div className="flex flex-wrap gap-3">
								<Button
									size="sm"
									pending={reuse.isPending}
									onClick={() => reuse.mutate(duplicate)}
								>
									Usar o cliente já cadastrado
								</Button>
								<Link
									to="/clientes/$id"
									params={{ id: duplicate }}
									className={cn(
										buttonVariants({ variant: "outline", size: "sm" }),
									)}
								>
									Ver o cadastro
								</Link>
							</div>
						)}
					</Notice>
				)}
				<div className="flex flex-col gap-3 sm:flex-row">
					<form.SubmitButton>
						{current ? "Salvar alterações" : "Abrir caso"}
					</form.SubmitButton>
					<Button variant="outline" onClick={() => router.history.back()}>
						Cancelar
					</Button>
				</div>
			</form.Form>
		</form.AppForm>
	);
}
