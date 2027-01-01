import { Button } from "@rito/ui/components/button";
import { Card } from "@rito/ui/components/card";
import type { ComboboxOption } from "@rito/ui/components/combobox";
import { Notice } from "@rito/ui/components/notice";
import { PageHeader } from "@rito/ui/components/page-header";
import { toast } from "@rito/ui/components/toast";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { BackLink } from "@/components/back-link.tsx";
import { revalidateLogic, useAppForm } from "@/components/form.tsx";
import { MaskedField } from "@/components/masked-field.tsx";
import { UnsavedGuard } from "@/components/unsaved-guard.tsx";
import { api, errorMessage, unwrap } from "@/lib/api.ts";
import { COURTS, courtOption } from "@/lib/courts.ts";
import { todayInOffice } from "@/lib/format.ts";
import { maskCnj } from "@/lib/masks.ts";
import { noticesKey } from "./-queries.ts";

export const Route = createFileRoute("/_app/publicacoes/nova")({
	head: () => ({ meta: [{ title: "Cadastrar publicação · Rito" }] }),
	component: NewNotice,
});

const schema = z.object({
	court: z
		.custom<ComboboxOption>()
		.nullable()
		.refine((court) => court !== null, "Escolha o tribunal."),
	cnjNumber: z
		.string()
		.transform((text) => text.replace(/\D/g, ""))
		.refine(
			(digits) => digits === "" || digits.length === 20,
			"O número do processo tem 20 dígitos.",
		),
	availableOn: z.iso
		.date("Digite uma data que exista, como 09/03/2027.")
		.refine((date) => date <= todayInOffice(), "Esta data ainda não chegou."),
	kind: z
		.string()
		.trim()
		.min(2, "Escreva o tipo, como intimação.")
		.max(100, "Escreva no máximo 100 letras."),
	unit: z.string().trim().max(300, "Escreva no máximo 300 letras."),
	text: z
		.string()
		.trim()
		.min(10, "Cole o texto inteiro da publicação.")
		.max(500_000, "O texto é longo demais."),
	link: z.literal("").or(
		z.url({
			protocol: /^https$/,
			error: "O link precisa começar com https.",
		}),
	),
});

function NewNotice() {
	const navigate = Route.useNavigate();
	const queryClient = useQueryClient();
	const register = useMutation({
		meta: { inlineError: true },
		mutationFn: (value: z.output<typeof schema>) =>
			unwrap(
				api.POST("/courts/notices", {
					body: {
						courtCode: value.court.value,
						cnjNumber: value.cnjNumber || null,
						availableOn: value.availableOn,
						kind: value.kind,
						court: value.unit || null,
						text: value.text,
						link: value.link || null,
					},
				}),
			),
		async onSuccess(notice) {
			await queryClient.invalidateQueries({ queryKey: noticesKey });
			toast.success("Publicação cadastrada.");
			await navigate({
				to: "/publicacoes",
				search: { id: notice.id },
				replace: true,
			});
		},
	});
	const defaultValues: z.input<typeof schema> = {
		court: courtOption("TJMG"),
		cnjNumber: "",
		availableOn: "",
		kind: "Intimação",
		unit: "",
		text: "",
		link: "",
	};
	const form = useAppForm({
		defaultValues,
		validationLogic: revalidateLogic(),
		validators: { onDynamic: schema },
		onSubmit: ({ value }) => register.mutateAsync(schema.parse(value)),
	});
	return (
		<div className="max-w-3xl">
			<BackLink to="/publicacoes">Publicações</BackLink>
			<PageHeader
				title="Cadastrar publicação"
				description="Para uma publicação que você achou fora do Rito. Ele lê o texto e sugere os prazos."
			/>
			<form.AppForm>
				<UnsavedGuard
					hasChanges={() =>
						!form.state.isDefaultValue && !form.state.isSubmitting
					}
				/>
				<form.Form>
					<Card>
						<form.AppField name="court">
							{(field) => (
								<field.ComboboxField label="Tribunal" options={COURTS} />
							)}
						</form.AppField>
						<form.AppField name="cnjNumber">
							{(field) => (
								<MaskedField
									field={field}
									mask={maskCnj}
									label="Número do processo"
									optional
									inputMode="numeric"
									placeholder="0000000-00.0000.0.00.0000"
								/>
							)}
						</form.AppField>
						<form.AppField name="availableOn">
							{(field) => (
								<field.DateField
									label="Disponibilizada em"
									hint="A data em que apareceu no diário. O Rito acha a data de publicação."
									max={todayInOffice()}
								/>
							)}
						</form.AppField>
						<form.AppField name="kind">
							{(field) => <field.TextField label="Tipo" autoComplete="off" />}
						</form.AppField>
						<form.AppField name="unit">
							{(field) => (
								<field.TextField
									label="Vara ou órgão"
									optional
									autoComplete="off"
								/>
							)}
						</form.AppField>
						<form.AppField name="text">
							{(field) => (
								<field.TextareaField
									label="Texto da publicação"
									hint="Cole o texto inteiro: o prazo pode estar no fim."
									className="[&_textarea]:min-h-48"
								/>
							)}
						</form.AppField>
						<form.AppField name="link">
							{(field) => (
								<field.TextField
									label="Link"
									optional
									inputMode="url"
									autoComplete="off"
								/>
							)}
						</form.AppField>
					</Card>
					{register.isError && (
						<Notice tone="danger">{errorMessage(register.error)}</Notice>
					)}
					<div className="flex flex-col-reverse gap-3 sm:flex-row">
						<Button
							variant="outline"
							onClick={() => navigate({ to: "/publicacoes" })}
						>
							Cancelar
						</Button>
						<form.SubmitButton>Cadastrar publicação</form.SubmitButton>
					</div>
				</form.Form>
			</form.AppForm>
		</div>
	);
}
