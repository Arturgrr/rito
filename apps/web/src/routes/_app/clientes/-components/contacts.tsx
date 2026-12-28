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
import { Notice } from "@rito/ui/components/notice";
import { toast } from "@rito/ui/components/toast";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { PlusIcon } from "lucide-react";
import { type ReactElement, useState } from "react";
import { z } from "zod";
import { revalidateLogic, useAppForm } from "@/components/form.tsx";
import { MaskedField } from "@/components/masked-field.tsx";
import { api, errorMessage, unwrap } from "@/lib/api.ts";
import { maskPhone } from "@/lib/masks.ts";
import { optionalEmail } from "../-client-values.ts";
import { type Client, type Contact, clientQuery } from "../-queries.ts";
import { EmailLink, PhoneLink } from "./contact-links.tsx";

/** Pessoas ligadas ao cliente: a filha que acompanha o processo, o RH da empresa. */
export function Contacts({ client }: { client: Client }) {
	const queryClient = useQueryClient();
	const remove = useMutation({
		mutationFn: (contactId: string) =>
			unwrap(
				api.DELETE("/clients/{id}/contacts/{contactId}", {
					params: { path: { id: client.id, contactId } },
				}),
			),
		async onSuccess() {
			await queryClient.invalidateQueries({
				queryKey: clientQuery(client.id).queryKey,
			});
			toast.success("Contato removido.");
		},
	});
	return (
		<Card>
			<CardHeader>
				<CardTitle>Outros contatos</CardTitle>
				<ContactDialog
					clientId={client.id}
					trigger={
						<Button variant="outline">
							<PlusIcon aria-hidden />
							Adicionar contato
						</Button>
					}
				/>
			</CardHeader>
			{client.contacts.length === 0 ? (
				<p className="text-muted-foreground">
					Nenhum familiar ou responsável cadastrado.
				</p>
			) : (
				<ul className="divide-y">
					{client.contacts.map((contact) => (
						<li
							key={contact.id}
							className="flex flex-wrap items-start justify-between gap-3 py-4 first:pt-0 last:pb-0"
						>
							<div className="min-w-0 space-y-1">
								<p>
									<span className="font-medium">{contact.name}</span>
									{contact.relationship && (
										<span className="text-muted-foreground">
											{" "}
											({contact.relationship})
										</span>
									)}
								</p>
								{(contact.phone || contact.email) && (
									<p className="flex flex-wrap gap-x-5 gap-y-1 wrap-anywhere">
										{contact.phone && <PhoneLink phone={contact.phone} />}
										{contact.email && <EmailLink email={contact.email} />}
									</p>
								)}
								{contact.notes && (
									<p className="text-muted-foreground whitespace-pre-line">
										{contact.notes}
									</p>
								)}
							</div>
							<div className="flex gap-2">
								<ContactDialog
									clientId={client.id}
									contact={contact}
									trigger={
										<Button
											variant="outline"
											size="sm"
											aria-label={`Editar ${contact.name}`}
										>
											Editar
										</Button>
									}
								/>
								<ConfirmAction
									trigger={
										<Button
											variant="outline"
											size="sm"
											aria-label={`Remover ${contact.name}`}
										>
											Remover
										</Button>
									}
									title={`Remover ${contact.name}?`}
									description="O telefone e o e-mail deste contato serão apagados do cadastro."
									confirmLabel="Remover contato"
									destructive
									onConfirm={() => remove.mutateAsync(contact.id)}
								/>
							</div>
						</li>
					))}
				</ul>
			)}
		</Card>
	);
}

function ContactDialog({
	clientId,
	contact,
	trigger,
}: {
	clientId: string;
	contact?: Contact;
	trigger: ReactElement;
}) {
	const [open, setOpen] = useState(false);
	return (
		<Dialog open={open} onOpenChange={setOpen}>
			<DialogTrigger render={trigger} />
			<DialogContent title={contact ? "Editar contato" : "Adicionar contato"}>
				<ContactForm
					clientId={clientId}
					{...(contact ? { contact } : {})}
					onDone={() => setOpen(false)}
				/>
			</DialogContent>
		</Dialog>
	);
}

const schema = z.object({
	name: z.string().trim().min(2, "Digite o nome do contato.").max(200),
	relationship: z.string().trim().max(100, "Use no máximo 100 letras."),
	phone: z.string().trim().max(40, "Use no máximo 40 letras."),
	email: optionalEmail,
	notes: z.string().trim().max(1000, "Use no máximo 1.000 letras."),
});

function ContactForm({
	clientId,
	contact,
	onDone,
}: {
	clientId: string;
	contact?: Contact;
	onDone: () => void;
}) {
	const queryClient = useQueryClient();
	const save = useMutation({
		meta: { inlineError: true },
		mutationFn: (body: z.output<typeof schema>) =>
			contact
				? unwrap(
						api.PUT("/clients/{id}/contacts/{contactId}", {
							params: { path: { id: clientId, contactId: contact.id } },
							body,
						}),
					)
				: unwrap(
						api.POST("/clients/{id}/contacts", {
							params: { path: { id: clientId } },
							body,
						}),
					),
		async onSuccess() {
			await queryClient.invalidateQueries({
				queryKey: clientQuery(clientId).queryKey,
			});
			toast.success(contact ? "Contato atualizado." : "Contato adicionado.");
			onDone();
		},
	});
	const form = useAppForm({
		defaultValues: {
			name: contact?.name ?? "",
			relationship: contact?.relationship ?? "",
			phone: contact?.phone ?? "",
			email: contact?.email ?? "",
			notes: contact?.notes ?? "",
		},
		validationLogic: revalidateLogic(),
		validators: { onDynamic: schema },
		onSubmit: ({ value }) => save.mutateAsync(schema.parse(value)),
	});
	return (
		<form.AppForm>
			<form.Form>
				{save.isError && (
					<Notice tone="danger">{errorMessage(save.error)}</Notice>
				)}
				<form.AppField name="name">
					{(field) => <field.TextField label="Nome" autoComplete="off" />}
				</form.AppField>
				<form.AppField name="relationship">
					{(field) => (
						<field.TextField
							label="Relação com o cliente"
							placeholder="Ex.: filha, gerente"
							optional
							autoComplete="off"
						/>
					)}
				</form.AppField>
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
				<form.AppField name="notes">
					{(field) => <field.TextareaField label="Observações" optional />}
				</form.AppField>
				<DialogFooter>
					<DialogClose render={<Button variant="outline">Cancelar</Button>} />
					<form.SubmitButton>Salvar</form.SubmitButton>
				</DialogFooter>
			</form.Form>
		</form.AppForm>
	);
}
