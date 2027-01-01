import { Button } from "@rito/ui/components/button";
import { Card, CardHeader, CardTitle } from "@rito/ui/components/card";
import { ConfirmAction } from "@rito/ui/components/confirm-action";
import {
	Dialog,
	DialogClose,
	DialogContent,
	DialogFooter,
	DialogTrigger,
} from "@rito/ui/components/dialog";
import { Field } from "@rito/ui/components/field";
import { Notice } from "@rito/ui/components/notice";
import { RadioGroup } from "@rito/ui/components/radio-group";
import { toast } from "@rito/ui/components/toast";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { PlusIcon } from "lucide-react";
import { useState } from "react";
import { z } from "zod";
import { revalidateLogic, useAppForm } from "@/components/form.tsx";
import { QueryView } from "@/components/query-view.tsx";
import { api, errorMessage, unwrap } from "@/lib/api.ts";
import { COURTS, courtOption } from "@/lib/courts.ts";
import { formatCivilDate } from "@/lib/format.ts";
import { daysBetween } from "@/lib/relative-date.ts";
import { useMe } from "@/lib/session.ts";
import { type Closure, closuresQuery, deadlinesKey } from "../-queries.ts";

export function Closures() {
	const queryClient = useQueryClient();
	const closures = useQuery(closuresQuery);
	const [affected, setAffected] = useState<string[]>([]);
	const { role } = useMe();
	const canEdit = role === "owner" || role === "admin";
	const remove = useMutation({
		mutationFn: (id: string) =>
			unwrap(
				api.DELETE("/deadlines/closures/{id}", { params: { path: { id } } }),
			),
		async onSuccess({ affectedDeadlineIds }) {
			await queryClient.invalidateQueries({ queryKey: deadlinesKey });
			setAffected(affectedDeadlineIds);
			toast.success("Feriado apagado.");
		},
	});
	return (
		<Card>
			<CardHeader>
				<CardTitle description="Feriados da cidade e suspensões que não estão no calendário do tribunal. Entram nas próximas contas; prazo já calculado não muda.">
					Cadastrados pelo escritório
				</CardTitle>
				{canEdit && <AddClosure />}
			</CardHeader>
			{affected.length > 0 && (
				<Notice
					tone="danger"
					title={
						affected.length === 1
							? "1 prazo vence antes sem este feriado"
							: `${affected.length} prazos vencem antes sem este feriado`
					}
				>
					<p>A data deles não mudou sozinha. Abra e confira.</p>
					<ul className="space-y-1">
						{affected.map((id, index) => (
							<li key={id}>
								<Link
									to="/prazos"
									search={{ id }}
									className="text-primary underline underline-offset-4"
								>
									Abrir prazo {affected.length > 1 && index + 1}
								</Link>
							</li>
						))}
					</ul>
				</Notice>
			)}
			<QueryView query={closures}>
				{(items) =>
					items.length === 0 ? (
						<p className="text-muted-foreground">Nenhum cadastrado.</p>
					) : (
						<ul className="divide-y">
							{items.map((closure) => (
								<li
									key={closure.id}
									className="flex flex-wrap items-start justify-between gap-3 py-3 first:pt-0 last:pb-0"
								>
									<ClosureText closure={closure} />
									{canEdit && (
										<ConfirmAction
											trigger={
												<Button
													variant="outline"
													size="sm"
													aria-label={`Apagar ${closure.reason}`}
												>
													Apagar
												</Button>
											}
											title={`Apagar “${closure.reason}”?`}
											description="Prazos calculados com ele podem vencer antes. O Rito mostra quais, sem mudar a data deles."
											confirmLabel="Apagar"
											destructive
											onConfirm={() => remove.mutateAsync(closure.id)}
										/>
									)}
								</li>
							))}
						</ul>
					)
				}
			</QueryView>
		</Card>
	);
}

function ClosureText({ closure }: { closure: Closure }) {
	const { startsOn, endsOn, courtCode, locality, kind, source } = closure;
	return (
		<div className="min-w-0 flex-1 basis-60">
			<p className="font-medium wrap-anywhere">{closure.reason}</p>
			<p className="tabular-nums">
				{startsOn === endsOn
					? formatCivilDate(startsOn)
					: `${formatCivilDate(startsOn)} a ${formatCivilDate(endsOn)}`}
			</p>
			<p className="text-muted-foreground">
				{courtCode}, {locality ? `só em ${locality}` : "todas as cidades"}.{" "}
				{kind === "closed" ? "Sem expediente" : "Só os prazos param"}.
			</p>
			{source && (
				<p className="text-muted-foreground wrap-anywhere">Fonte: {source}</p>
			)}
		</div>
	);
}

function AddClosure() {
	const [open, setOpen] = useState(false);
	return (
		<Dialog open={open} onOpenChange={setOpen}>
			<DialogTrigger
				render={
					<Button>
						<PlusIcon aria-hidden />
						Adicionar
					</Button>
				}
			/>
			<DialogContent
				title="Adicionar feriado ou suspensão"
				description="Ele adia prazos. Cadastre só o que você conferiu no site ou em ato do tribunal."
			>
				<ClosureForm onDone={() => setOpen(false)} />
			</DialogContent>
		</Dialog>
	);
}

const date = z.iso.date("Digite uma data que exista, como 09/03/2027.");
const schema = z
	.object({
		reason: z
			.string()
			.trim()
			.min(3, "Escreva o nome do feriado ou o motivo.")
			.max(200, "Escreva no máximo 200 letras."),
		court: z
			.object({ value: z.string(), label: z.string() })
			.nullable()
			.refine((court) => court !== null, "Escolha o tribunal."),
		locality: z
			.string()
			.trim()
			.max(100, "Escreva no máximo 100 letras.")
			.refine((text) => text.length !== 1, "Escreva o nome da cidade."),
		startsOn: date,
		endsOn: z.literal("").or(date),
		kind: z.enum(["closed", "suspended"]),
		source: z.string().trim().max(500, "Escreva no máximo 500 letras."),
	})
	.superRefine(({ startsOn, endsOn }, ctx) => {
		if (!endsOn) return;
		const length = daysBetween(startsOn, endsOn);
		if (length < 0 || length > 60) {
			ctx.addIssue({
				code: "custom",
				path: ["endsOn"],
				message:
					length < 0
						? "O fim não pode ser antes do início."
						: "Cadastre no máximo 60 dias de cada vez.",
			});
		}
	});

function ClosureForm({ onDone }: { onDone: () => void }) {
	const queryClient = useQueryClient();
	const add = useMutation({
		meta: { inlineError: true },
		mutationFn: (value: z.output<typeof schema>) =>
			unwrap(
				api.POST("/deadlines/closures", {
					body: {
						reason: value.reason,
						courtCode: value.court.value,
						locality: value.locality || null,
						startsOn: value.startsOn,
						endsOn: value.endsOn || value.startsOn,
						kind: value.kind,
						source: value.source || null,
					},
				}),
			),
		async onSuccess() {
			await queryClient.invalidateQueries({ queryKey: deadlinesKey });
			toast.success("Cadastrado. Vale para as próximas contas.");
			onDone();
		},
	});
	const defaultValues: z.input<typeof schema> = {
		reason: "",
		court: courtOption("TJMG"),
		locality: "",
		startsOn: "",
		endsOn: "",
		kind: "closed",
		source: "",
	};
	const form = useAppForm({
		defaultValues,
		validationLogic: revalidateLogic(),
		validators: { onDynamic: schema },
		onSubmit: ({ value }) => add.mutateAsync(schema.parse(value)),
	});
	return (
		<form.AppForm>
			<form.Form>
				{add.isError && (
					<Notice tone="danger">{errorMessage(add.error)}</Notice>
				)}
				<form.AppField name="reason">
					{(field) => (
						<field.TextField label="Feriado ou motivo" autoComplete="off" />
					)}
				</form.AppField>
				<form.AppField name="court">
					{(field) => <field.ComboboxField label="Tribunal" options={COURTS} />}
				</form.AppField>
				<form.AppField name="locality">
					{(field) => (
						<field.TextField
							label="Cidade"
							hint="Em branco, vale para o tribunal inteiro."
							optional
							autoComplete="off"
						/>
					)}
				</form.AppField>
				<div className="grid gap-5 sm:grid-cols-2">
					<form.AppField name="startsOn">
						{(field) => <field.DateField label="Dia ou início" />}
					</form.AppField>
					<form.AppField name="endsOn">
						{(field) => (
							<field.DateField label="Fim, se for mais de um dia" optional />
						)}
					</form.AppField>
				</div>
				<form.Field name="kind">
					{(field) => (
						<Field label="O que acontece">
							<RadioGroup
								value={field.state.value}
								onValueChange={field.handleChange}
								options={[
									{
										value: "closed",
										label: "Sem expediente",
										description: "O fórum não abre.",
									},
									{
										value: "suspended",
										label: "Só os prazos param",
										description: "O fórum abre, mas os prazos não correm.",
									},
								]}
							/>
						</Field>
					)}
				</form.Field>
				<form.AppField name="source">
					{(field) => (
						<field.TextField
							label="Onde você conferiu"
							hint="Portaria, link ou site."
							optional
							autoComplete="off"
						/>
					)}
				</form.AppField>
				<DialogFooter>
					<DialogClose render={<Button variant="outline">Cancelar</Button>} />
					<form.SubmitButton>Adicionar</form.SubmitButton>
				</DialogFooter>
			</form.Form>
		</form.AppForm>
	);
}
