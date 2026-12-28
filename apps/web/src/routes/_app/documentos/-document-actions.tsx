import { Button } from "@rito/ui/components/button";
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
import { useNavigate } from "@tanstack/react-router";
import { DownloadIcon } from "lucide-react";
import { type ReactElement, useState } from "react";
import { z } from "zod";
import { revalidateLogic, useAppForm } from "@/components/form.tsx";
import { api, unwrap } from "@/lib/api.ts";
import { useCaseTitles, useClientNames } from "@/lib/case-client.ts";
import { formatCivilDate, todayInOffice } from "@/lib/format.ts";
import { DetailsForm, type DetailsInput } from "./-details-form.tsx";
import { useDocumentAction, useDownload } from "./-mutations.ts";
import type { DocumentDetails } from "./-queries.ts";

export function ApproveButton({
	document,
	version,
	disabled,
}: {
	document: DocumentDetails;
	/** A que está na tela, não a última: aprovar é sobre o que a pessoa leu. */
	version: number;
	disabled: boolean;
}) {
	const approve = useDocumentAction(
		() =>
			unwrap(
				api.POST("/documents/{id}/approval", {
					params: { path: { id: document.id } },
					body: { version },
				}),
			),
		"Documento aprovado.",
	);
	const byAgent = document.latestVersion.authorKind === "agent";
	return (
		<ConfirmAction
			trigger={
				<Button variant="outline" disabled={disabled}>
					Aprovar
				</Button>
			}
			title={`Aprovar a versão ${version}?`}
			description={
				<>
					{byAgent && (
						<p className="text-foreground mb-2 font-medium">
							Esta versão foi escrita por agente de IA. Confira fatos, leis e
							julgados citados antes de aprovar.
						</p>
					)}
					<p>
						O texto e os dados preenchidos ficam travados. Se precisar corrigir
						antes de protocolar, dá para reabrir.
					</p>
				</>
			}
			confirmLabel={`Aprovar a versão ${version}`}
			onConfirm={() => approve.mutateAsync()}
		/>
	);
}

export function ReopenButton({ id }: { id: string }) {
	const reopen = useDocumentAction(
		() =>
			unwrap(
				api.DELETE("/documents/{id}/approval", { params: { path: { id } } }),
			),
		"Documento reaberto.",
	);
	return (
		<ConfirmAction
			trigger={<Button variant="outline">Reabrir para corrigir</Button>}
			title="Desfazer a aprovação?"
			description="O documento volta a ser rascunho e vai precisar ser aprovado de novo."
			confirmLabel="Reabrir"
			onConfirm={() => reopen.mutateAsync()}
		/>
	);
}

export function DownloadButton({
	document,
	version,
}: {
	document: DocumentDetails;
	version: number;
}) {
	const download = useDownload();
	const approved = document.approval?.version === version;
	return (
		<Button
			variant="outline"
			pending={download.isPending}
			onClick={() =>
				download.mutate({
					name: `${document.title}${approved ? "" : " (rascunho)"}.docx`,
					load: () =>
						unwrap(
							api.GET("/documents/{id}/docx", {
								params: { path: { id: document.id }, query: { version } },
								parseAs: "blob",
							}),
						),
				})
			}
		>
			<DownloadIcon aria-hidden />
			Baixar em Word
		</Button>
	);
}

export function DeleteDraftButton({ id }: { id: string }) {
	const navigate = useNavigate();
	const queryClient = useQueryClient();
	const remove = useMutation({
		mutationFn: () =>
			unwrap(api.DELETE("/documents/{id}", { params: { path: { id } } })),
		async onSuccess() {
			// Sai antes de reler: esta tela não existe mais.
			await navigate({ to: "/documentos", replace: true });
			toast.success("Rascunho excluído.");
			void queryClient.invalidateQueries({ queryKey: ["documents"] });
		},
	});
	return (
		<ConfirmAction
			trigger={
				<Button variant="ghost" className="text-destructive">
					Excluir rascunho
				</Button>
			}
			title="Excluir este rascunho?"
			description="Todas as versões dele somem da lista."
			confirmLabel="Excluir"
			destructive
			onConfirm={() => remove.mutateAsync()}
		/>
	);
}

const filingSchema = z.object({
	filedOn: z.iso.date("Digite a data do protocolo."),
	protocolNumber: z
		.string()
		.trim()
		.min(1, "Digite o número do protocolo.")
		.max(100, "Use até 100 caracteres."),
});

export function FilingDialog({
	document,
	trigger,
}: {
	document: DocumentDetails;
	trigger: ReactElement;
}) {
	const [open, setOpen] = useState(false);
	return (
		<Dialog open={open} onOpenChange={setOpen}>
			<DialogTrigger render={trigger} />
			<DialogContent
				title={document.filing ? "Corrigir protocolo" : "Registrar protocolo"}
				description="O Rito não protocola. Anote aqui o que você já protocolou no site do tribunal."
			>
				<FilingForm document={document} onDone={() => setOpen(false)} />
			</DialogContent>
		</Dialog>
	);
}

function FilingForm({
	document: { id, filing },
	onDone,
}: {
	document: DocumentDetails;
	onDone: () => void;
}) {
	const record = useDocumentAction(
		(body: z.output<typeof filingSchema>) =>
			unwrap(
				api.PUT("/documents/{id}/filing", { params: { path: { id } }, body }),
			),
		"Protocolo registrado.",
	);
	const today = todayInOffice();
	const form = useAppForm({
		defaultValues: {
			filedOn: filing?.filedOn ?? today,
			protocolNumber: filing?.protocolNumber ?? "",
		},
		validationLogic: revalidateLogic(),
		validators: {
			onDynamic: filingSchema.refine(({ filedOn }) => filedOn <= today, {
				path: ["filedOn"],
				message: `A data não pode passar de hoje, ${formatCivilDate(today)}.`,
			}),
		},
		async onSubmit({ value }) {
			await record.mutateAsync(filingSchema.parse(value));
			onDone();
		},
	});
	return (
		<form.AppForm>
			<form.Form>
				<form.AppField name="filedOn">
					{(field) => <field.DateField label="Data do protocolo" max={today} />}
				</form.AppField>
				<form.AppField name="protocolNumber">
					{(field) => (
						<field.TextField label="Número do protocolo" autoComplete="off" />
					)}
				</form.AppField>
				{!filing && (
					<Notice tone="info">
						Depois de registrado, o texto não pode mais mudar.
					</Notice>
				)}
				<DialogFooter>
					<DialogClose render={<Button variant="outline">Cancelar</Button>} />
					<form.SubmitButton>
						{filing ? "Salvar correção" : "Registrar"}
					</form.SubmitButton>
				</DialogFooter>
			</form.Form>
		</form.AppForm>
	);
}

export function DetailsDialog({ document }: { document: DocumentDetails }) {
	const [open, setOpen] = useState(false);
	return (
		<Dialog open={open} onOpenChange={setOpen}>
			<DialogTrigger
				render={<Button variant="outline">Dados do documento</Button>}
			/>
			<DialogContent title="Dados do documento">
				<EditDetails document={document} onDone={() => setOpen(false)} />
			</DialogContent>
		</Dialog>
	);
}

function EditDetails({
	document,
	onDone,
}: {
	document: DocumentDetails;
	onDone: () => void;
}) {
	const { id, caseId, clientId } = document;
	// A revisão de quando a janela abriu: se outra pessoa mudou depois, a API avisa.
	const [revision] = useState(document.revision);
	const caseTitles = useCaseTitles([caseId]);
	const clientNames = useClientNames([clientId]);
	const queryClient = useQueryClient();
	const update = useMutation({
		meta: { inlineError: true },
		mutationFn: (details: DetailsInput) =>
			unwrap(
				api.PATCH("/documents/{id}", {
					params: { path: { id } },
					body: { ...details, revision },
				}),
			),
		async onSuccess() {
			await queryClient.invalidateQueries({ queryKey: ["documents"] });
			toast.success("Dados do documento salvos.");
			onDone();
		},
	});
	return (
		<DetailsForm
			initial={{
				title: document.title,
				kind: document.kind,
				case: caseId
					? { value: caseId, label: caseTitles.get(caseId) ?? "" }
					: null,
				client: clientId
					? { value: clientId, label: clientNames.get(clientId) ?? "" }
					: null,
				proceedingId: document.proceedingId,
				oabRegistrationId: document.oabRegistrationId,
			}}
			submitLabel="Salvar"
			error={update.error}
			onSubmit={(details) => update.mutateAsync(details)}
		/>
	);
}
