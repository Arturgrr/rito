import { Button } from "@rito/ui/components/button";
import {
	Dialog,
	DialogClose,
	DialogContent,
	DialogFooter,
	DialogTrigger,
} from "@rito/ui/components/dialog";
import { type ReactElement, type ReactNode, useState } from "react";
import { z } from "zod";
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
	/** Os limites do campo na API. */
	minLength?: number;
	maxLength?: number;
	/** O verbo da ação ("Dispensar prazo"). */
	confirmLabel: string;
	destructive?: boolean;
	/** Recebe `null` se nada foi escrito. Se falhar, avise o erro (`useDecision` já faz isso): a janela fica aberta. */
	onConfirm: (note: string | null) => Promise<unknown>;
}

/**
 * Confirmação com espaço para anotar o motivo. Sem anotação, use `ConfirmAction`.
 *
 * Como lá, trocar a ação no mesmo lugar fecha a janela: o motivo escrito para uma não vai parar na outra.
 */
export function NoteDialog(props: NoteDialogProps & { trigger: ReactElement }) {
	return <Question key={props.confirmLabel} {...props} />;
}

function Question({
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
	minLength = 2,
	maxLength = 1000,
	confirmLabel,
	destructive = false,
	onConfirm,
	onDone,
}: Omit<NoteDialogProps, "title" | "description"> & { onDone: () => void }) {
	const note = z
		.string()
		.trim()
		.max(
			maxLength,
			`Escreva no máximo ${maxLength.toLocaleString("pt-BR")} letras.`,
		)
		.refine(
			(text) => text.length >= minLength || (text === "" && !requiredMessage),
			requiredMessage ?? "Escreva um pouco mais ou deixe em branco.",
		);
	const form = useAppForm({
		defaultValues: { note: "" },
		validationLogic: revalidateLogic(),
		validators: { onDynamic: z.object({ note }) },
		async onSubmit({ value }) {
			await onConfirm(value.note.trim() || null);
			onDone();
		},
	});
	return (
		<form.AppForm>
			<form.Form>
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
