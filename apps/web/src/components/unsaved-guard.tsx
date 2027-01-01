import { DiscardQuestion } from "@rito/ui/components/discard-guard";
import { useBlocker } from "@tanstack/react-router";

/**
 * Pergunta antes de trocar ou fechar a tela com algo digitado. Ponha em formulário de página; dentro de
 * `Dialog` e `Sheet`, `form.Form` já cuida disso.
 */
export function UnsavedGuard({ hasChanges }: { hasChanges: () => boolean }) {
	const blocker = useBlocker({
		shouldBlockFn: hasChanges,
		enableBeforeUnload: hasChanges,
		withResolver: true,
	});
	return (
		<DiscardQuestion
			open={blocker.status === "blocked"}
			onKeep={() => blocker.reset?.()}
			onDiscard={() => blocker.proceed?.()}
		/>
	);
}
