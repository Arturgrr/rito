import {
	AlertDialog,
	AlertDialogClose,
	AlertDialogContent,
	AlertDialogTrigger,
} from "@rito/ui/components/alert-dialog";
import { Button } from "@rito/ui/components/button";
import { DialogFooter } from "@rito/ui/components/dialog-footer";
import type * as React from "react";
import { useState } from "react";

interface ConfirmActionProps {
	/** O botão que abre a pergunta, por exemplo `<Button variant="outline">Remover</Button>`. */
	trigger: React.ReactElement;
	title: React.ReactNode;
	/** Diga a consequência, não repita o título. */
	description?: React.ReactNode;
	/** O verbo da ação ("Remover"), nunca "Sim" ou "OK". */
	confirmLabel: string;
	cancelLabel?: string;
	destructive?: boolean;
	onConfirm: () => Promise<unknown>;
}

/**
 * Botão que pergunta antes de agir. A janela só fecha quando `onConfirm` termina bem;
 * se falhar, continua aberta e quem avisa o erro é a mutação (`useMutation` já faz isso).
 *
 * Se a tela trocar esta ação por outra no mesmo lugar, a janela aberta fecha: a pergunta nunca muda
 * debaixo do dedo de quem ia confirmar.
 */
function ConfirmAction(props: ConfirmActionProps) {
	return <Question key={props.confirmLabel} {...props} />;
}

function Question({
	trigger,
	title,
	description,
	confirmLabel,
	cancelLabel = "Cancelar",
	destructive = false,
	onConfirm,
}: ConfirmActionProps) {
	const [open, setOpen] = useState(false);
	const [pending, setPending] = useState(false);

	async function confirm() {
		setPending(true);
		try {
			await onConfirm();
			setOpen(false);
		} catch {
			// Já avisado por quem fez o pedido. A janela aberta permite tentar de novo.
		} finally {
			setPending(false);
		}
	}

	return (
		<AlertDialog open={open} onOpenChange={(next) => pending || setOpen(next)}>
			<AlertDialogTrigger render={trigger} />
			<AlertDialogContent title={title} description={description}>
				<DialogFooter>
					<AlertDialogClose
						disabled={pending}
						render={<Button variant="outline">{cancelLabel}</Button>}
					/>
					<Button
						variant={destructive ? "destructive" : "default"}
						pending={pending}
						onClick={confirm}
					>
						{confirmLabel}
					</Button>
				</DialogFooter>
			</AlertDialogContent>
		</AlertDialog>
	);
}

export { ConfirmAction };
