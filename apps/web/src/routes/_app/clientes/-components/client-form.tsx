import { Button, buttonVariants } from "@rito/ui/components/button";
import { Card, CardHeader, CardTitle } from "@rito/ui/components/card";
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
import {
	BY_KIND,
	type ClientValues,
	clientBody,
	clientSchema,
	clientValues,
	KIND_OPTIONS,
} from "../-client-values.ts";
import {
	type Client,
	clientQuery,
	clientsKey,
	duplicatedClientId,
	fieldError,
} from "../-queries.ts";

/** Cadastro completo. Sem `client`, cria um novo. Só o nome é obrigatório. */
export function ClientForm({ client }: { client?: Client }) {
	const queryClient = useQueryClient();
	const navigate = useNavigate();
	const router = useRouter();
	const save = useMutation({
		meta: { inlineError: true },
		mutationFn: (body: ClientValues) =>
			client
				? unwrap(
						api.PATCH("/clients/{id}", {
							params: { path: { id: client.id } },
							body,
						}),
					)
				: unwrap(api.POST("/clients/", { body })),
		async onSuccess(saved) {
			await queryClient.invalidateQueries({ queryKey: clientsKey });
			// O nome do cliente aparece na lista e na tela dos casos.
			void queryClient.invalidateQueries({ queryKey: ["cases"] });
			queryClient.setQueryData(clientQuery(saved.id).queryKey, saved);
			toast.success(client ? "Cadastro atualizado." : "Cliente cadastrado.");
			await navigate({
				to: "/clientes/$id",
				params: { id: saved.id },
				replace: true,
			});
		},
	});
	const form = useAppForm({
		defaultValues: clientValues(client),
		validationLogic: revalidateLogic(),
		validators: { onDynamic: clientSchema },
		onSubmit: ({ value }) =>
			save.mutateAsync(clientBody(clientSchema.parse(value))),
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
					<form.AppField name="kind">
						{(field) => (
							<Field label="Tipo de cliente">
								<RadioGroup
									className="flex-row gap-8"
									options={KIND_OPTIONS}
									value={field.state.value}
									onValueChange={field.handleChange}
								/>
							</Field>
						)}
					</form.AppField>
					<form.Subscribe selector={({ values }) => values.kind}>
						{(kind) => (
							<div className="grid gap-5 sm:grid-cols-2">
								<form.AppField name="name">
									{(field) => (
										<field.TextField
											label={BY_KIND[kind].name}
											autoComplete="off"
											className="sm:col-span-2"
										/>
									)}
								</form.AppField>
								<form.AppField
									name="document"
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
								{kind === "person" && (
									<form.AppField name="identityCard">
										{(field) => (
											<field.TextField label="RG" optional autoComplete="off" />
										)}
									</form.AppField>
								)}
								<form.AppField name="phone">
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
								<form.AppField name="email">
									{(field) => (
										<field.TextField
											label="E-mail"
											optional
											type="email"
											autoComplete="off"
										/>
									)}
								</form.AppField>
							</div>
						)}
					</form.Subscribe>
				</Card>
				<Card>
					<CardHeader>
						<CardTitle description="Usado para preencher procurações, contratos e petições. Escreva como deve sair no documento.">
							Qualificação
						</CardTitle>
					</CardHeader>
					<div className="grid gap-5 sm:grid-cols-2">
						<form.Subscribe selector={({ values }) => values.kind}>
							{(kind) =>
								kind === "person" && (
									<>
										<form.AppField name="nationality">
											{(field) => (
												<field.TextField
													label="Nacionalidade"
													optional
													placeholder="Ex.: brasileira"
													autoComplete="off"
												/>
											)}
										</form.AppField>
										<form.AppField name="maritalStatus">
											{(field) => (
												<field.TextField
													label="Estado civil"
													optional
													placeholder="Ex.: casada"
													autoComplete="off"
												/>
											)}
										</form.AppField>
										<form.AppField name="occupation">
											{(field) => (
												<field.TextField
													label="Profissão"
													optional
													placeholder="Ex.: professora"
													autoComplete="off"
													className="sm:col-span-2"
												/>
											)}
										</form.AppField>
									</>
								)
							}
						</form.Subscribe>
						<form.AppField name="address">
							{(field) => (
								<field.TextareaField
									label="Endereço completo"
									optional
									placeholder="Rua, número, bairro, cidade, estado e CEP"
									className="sm:col-span-2"
								/>
							)}
						</form.AppField>
					</div>
				</Card>
				<Card>
					<form.AppField name="notes">
						{(field) => <field.TextareaField label="Observações" optional />}
					</form.AppField>
				</Card>
				{save.isError && (
					<Notice tone="danger">
						<p>{documentError ?? errorMessage(save.error)}</p>
						{duplicate && (
							<Link
								to="/clientes/$id"
								params={{ id: duplicate }}
								className={cn(
									buttonVariants({ variant: "outline", size: "sm" }),
								)}
							>
								Abrir o cadastro que já existe
							</Link>
						)}
					</Notice>
				)}
				<div className="flex flex-col gap-3 sm:flex-row">
					<form.SubmitButton>
						{client ? "Salvar alterações" : "Cadastrar cliente"}
					</form.SubmitButton>
					<Button variant="outline" onClick={() => router.history.back()}>
						Cancelar
					</Button>
				</div>
			</form.Form>
		</form.AppForm>
	);
}
