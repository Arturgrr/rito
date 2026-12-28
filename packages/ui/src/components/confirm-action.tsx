import {
	AlertDialog,
	AlertDialogClose,
	AlertDialogContent,
	AlertDialogTrigger,
} from "@rito/ui/components/alert-dialog";
import { Button } from "@rito/ui/components/button";
import { DialogFooter } from "@rito/ui/components/dialog";
import type * as React from "react";
import { useState } from "react";

/**
 * Botão que pergunta antes de agir. A janela só fecha quando `onConfirm` termina bem;
 * se falhar, continua aberta e quem avisa o erro é a mutação (`useMutation` já faz isso).
 */
function ConfirmAction({
	trigger,
	title,
	description,
	confirmLabel,
	cancelLabel = "Cancelar",
	destructive = false,
	onConfirm,
}: {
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
}) {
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
