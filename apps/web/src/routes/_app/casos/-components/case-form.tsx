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
import { useState } from "react";
import { revalidateLogic, useAppForm } from "@/components/form.tsx";
import { MaskedField } from "@/components/masked-field.tsx";
import { UnsavedGuard } from "@/components/unsaved-guard.tsx";
import { api, errorMessage, unwrap } from "@/lib/api.ts";
import { formatCnj } from "@/lib/format.ts";
import { maskPhone } from "@/lib/masks.ts";
import { BY_KIND, KIND_OPTIONS } from "../../clientes/-client-values.ts";
import {
	clientQuery,
	clientsKey,
	duplicatedClientId,
	fieldError,
} from "../../clientes/-queries.ts";
import type { NoticeDetail } from "../../publicacoes/-queries.ts";
import {
	type CaseValues,
	caseBody,
	caseSchema,
	caseValues,
} from "../-case-values.ts";
import { courtOfCnj } from "../-cnj.ts";
import { AREA_OPTIONS, STATUS } from "../-labels.ts";
import {
	type CaseDetail,
	caseQuery,
	casesKey,
	refreshProceedings,
} from "../-queries.ts";
import { SEALED_LABEL } from "./case-badges.tsx";
import { ClientsField } from "./clients-field.tsx";
import { MonitoringSummary } from "./monitoring-summary.tsx";

const STATUS_OPTIONS = (["prospect", "active", "suspended"] as const).map(
	(value) => ({ value, label: STATUS[value].label }),
);

/** Abre um caso, com o cliente junto se ele for novo, ou altera um que já existe. */
export function CaseForm({
	current,
	client,
	notice,
}: {
	current?: CaseDetail;
	/** Cliente já escolhido, quando se vem da tela dele. */
	client?: ComboboxOption;
	/** Publicação que deu origem ao caso: o processo dela entra junto, e ela fica vinculada. */
	notice?: NoticeDetail;
}) {
	const queryClient = useQueryClient();
	const navigate = useNavigate();
	const router = useRouter();
	// Se cadastrar o processo ou vincular falhar, tentar de novo continua neste caso em vez de abrir outro.
	const [openedId, setOpenedId] = useState<string>();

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
			const id = current?.id ?? openedId;
			const saved = await unwrap(
				id
					? api.PATCH("/cases/{id}", { params: { path: { id } }, body })
					: api.POST("/cases/", { body }),
			);
			if (notice) {
				setOpenedId(saved.id);
				await attachNotice(saved, notice, values.sealed);
			}
			return saved;
		},
		async onSuccess(saved) {
			if (notice) {
				toast.success("Caso aberto e publicação vinculada.");
				await navigate({
					to: "/publicacoes",
					search: { id: notice.id },
					replace: true,
				});
				// Só depois de sair: atualizar antes trocaria este formulário por "já está vinculada".
				await refreshProceedings(queryClient);
				return;
			}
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
			...(notice ? { notice } : {}),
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
				{notice?.cnjNumber && (
					<Card>
						<div>
							<p className="text-muted-foreground">
								Processo que entra neste caso
							</p>
							<p className="text-lg font-semibold tabular-nums">
								{formatCnj(notice.cnjNumber)}
							</p>
							<p>{courtOfCnj(notice.cnjNumber) ?? notice.courtCode}</p>
						</div>
						<form.AppField name="sealed">
							{(field) => <field.CheckboxField label={SEALED_LABEL} />}
						</form.AppField>
						<MonitoringSummary />
					</Card>
				)}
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
						{openedId && (
							<p>
								O caso já foi aberto, mas a publicação ainda não está vinculada
								a ele. Tente de novo: não será aberto outro caso.
							</p>
						)}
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

/** Cadastra o processo da publicação no caso e vincula a publicação. Pode repetir: o que já foi feito não se refaz. */
async function attachNotice(
	{ id: caseId, proceedings }: CaseDetail,
	{ id, cnjNumber }: NoticeDetail,
	sealed: boolean,
) {
	const proceeding =
		cnjNumber &&
		(proceedings.find((item) => item.cnjNumber === cnjNumber) ??
			(await unwrap(
				api.POST("/cases/{id}/proceedings", {
					params: { path: { id: caseId } },
					body: { cnjNumber, sealed },
				}),
			)));
	await unwrap(
		api.PUT("/courts/notices/{id}/link", {
			params: { path: { id } },
			body: { caseId, proceedingId: proceeding ? proceeding.id : null },
		}),
	);
}
