import {
	AlertDialog,
	AlertDialogContent,
} from "@rito/ui/components/alert-dialog";
import { Button } from "@rito/ui/components/button";
import { DialogFooter } from "@rito/ui/components/dialog";
import { useBlocker } from "@tanstack/react-router";

/** Pergunta antes de sair de um formulário longo com algo digitado. */
export function UnsavedGuard({ hasChanges }: { hasChanges: () => boolean }) {
	const blocker = useBlocker({
		shouldBlockFn: hasChanges,
		enableBeforeUnload: hasChanges,
		withResolver: true,
	});
	return (
		<AlertDialog open={blocker.status === "blocked"}>
			<AlertDialogContent
				title="Sair sem salvar?"
				description="O que você digitou nesta tela será perdido."
			>
				<DialogFooter>
					<Button variant="outline" onClick={() => blocker.proceed?.()}>
						Sair sem salvar
					</Button>
					<Button onClick={() => blocker.reset?.()}>Continuar editando</Button>
				</DialogFooter>
			</AlertDialogContent>
		</AlertDialog>
	);
}
