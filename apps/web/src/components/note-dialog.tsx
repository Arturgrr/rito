import { Button } from "@rito/ui/components/button";
import {
	Dialog,
	DialogClose,
	DialogContent,
	DialogFooter,
	DialogTrigger,
} from "@rito/ui/components/dialog";
import { Notice } from "@rito/ui/components/notice";
import { type ReactElement, type ReactNode, useState } from "react";
import { z } from "zod";
import { errorMessage } from "@/lib/api.ts";
import { revalidateLogic, useAppForm } from "./form.tsx";

interface NoteDialogProps {
	title: string;
	/** A consequência da ação. */
	description?: string;
	children?: ReactNode;
	noteLabel: string;
	noteHint?: string;
	/** Mensagem se faltar a anotação. Sem ela, a anotação é opcional. */
	requiredMessage?: string;
	/** O verbo da ação ("Dispensar prazo"). */
	confirmLabel: string;
	destructive?: boolean;
	/** Recebe `null` se nada foi escrito. Se falhar, a janela continua aberta com o erro. */
	onConfirm: (note: string | null) => Promise<unknown>;
}

/** Confirmação com espaço para anotar o motivo. Sem anotação, use `ConfirmAction`. */
export function NoteDialog({
	trigger,
	title,
	description,
	...form
}: NoteDialogProps & { trigger: ReactElement }) {
	const [open, setOpen] = useState(false);
	return (
		<Dialog open={open} onOpenChange={setOpen}>
			<DialogTrigger render={trigger} />
			<DialogContent title={title} description={description}>
				<NoteForm {...form} onDone={() => setOpen(false)} />
			</DialogContent>
		</Dialog>
	);
}

function NoteForm({
	children,
	noteLabel,
	noteHint,
	requiredMessage,
	confirmLabel,
	destructive = false,
	onConfirm,
	onDone,
}: Omit<NoteDialogProps, "title" | "description"> & { onDone: () => void }) {
	const [error, setError] = useState<string>();
	const note = z
		.string()
		.trim()
		.max(1000, "Escreva no máximo 1.000 letras.")
		.refine(
			(text) => text.length >= 2 || (text === "" && !requiredMessage),
			requiredMessage ?? "Escreva um pouco mais ou deixe em branco.",
		);
	const form = useAppForm({
		defaultValues: { note: "" },
		validationLogic: revalidateLogic(),
		validators: { onDynamic: z.object({ note }) },
		async onSubmit({ value }) {
			setError(undefined);
			try {
				await onConfirm(value.note.trim() || null);
				onDone();
			} catch (cause) {
				setError(errorMessage(cause));
			}
		},
	});
	return (
		<form.AppForm>
			<form.Form>
				{error && <Notice tone="danger">{error}</Notice>}
				{children}
				<form.AppField name="note">
					{(field) => (
						<field.TextareaField
							label={noteLabel}
							hint={noteHint}
							optional={!requiredMessage}
						/>
					)}
				</form.AppField>
				<DialogFooter>
					<DialogClose render={<Button variant="outline">Cancelar</Button>} />
					<form.SubmitButton variant={destructive ? "destructive" : "default"}>
						{confirmLabel}
					</form.SubmitButton>
				</DialogFooter>
			</form.Form>
		</form.AppForm>
	);
}
