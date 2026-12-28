import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import {
	AlertDialog,
	AlertDialogContent,
} from "@rito/ui/components/alert-dialog";
import { Button } from "@rito/ui/components/button";
import { DialogFooter } from "@rito/ui/components/dialog-footer";
import {
	createContext,
	type ReactNode,
	useCallback,
	useContext,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";

type HasChanges = () => boolean;

const GuardContext = createContext<{
	register: (hasChanges: HasChanges) => () => void;
	wasDiscarded: () => boolean;
} | null>(null);

/** "Sair sem salvar?", igual ao fechar uma janela e ao trocar de tela. */
function DiscardQuestion({
	open,
	onKeep,
	onDiscard,
}: {
	open: boolean;
	onKeep: () => void;
	onDiscard: () => void;
}) {
	return (
		<AlertDialog open={open} onOpenChange={(next) => next || onKeep()}>
			<AlertDialogContent
				title="Sair sem salvar?"
				description="O que você digitou será perdido."
			>
				<DialogFooter>
					<Button variant="outline" onClick={onDiscard}>
						Sair sem salvar
					</Button>
					<Button onClick={onKeep}>Continuar editando</Button>
				</DialogFooter>
			</AlertDialogContent>
		</AlertDialog>
	);
}

type RootProps = Omit<DialogPrimitive.Root.Props, "children"> & {
	children?: ReactNode;
};
type ChangeDetails = Parameters<
	NonNullable<DialogPrimitive.Root.Props["onOpenChange"]>
>[1];

/**
 * Raiz de `Dialog` e `Sheet`. Esc, clique fora, "Fechar" e "Cancelar" perguntam antes de jogar fora o que
 * foi digitado. Fechar pelo código (`setOpen(false)` depois de salvar) não pergunta.
 */
function GuardedDialog({
	open: openProp,
	defaultOpen = false,
	onOpenChange,
	children,
	...props
}: RootProps) {
	const [innerOpen, setInnerOpen] = useState(defaultOpen);
	const open = openProp ?? innerOpen;
	const [asking, setAsking] = useState<ChangeDetails | null>(null);
	const checks = useRef(new Set<HasChanges>());
	const discarded = useRef(false);

	useEffect(() => {
		if (open) discarded.current = false;
	}, [open]);

	const guard = useMemo(
		() => ({
			register(hasChanges: HasChanges) {
				checks.current.add(hasChanges);
				return () => {
					checks.current.delete(hasChanges);
				};
			},
			wasDiscarded: () => discarded.current,
		}),
		[],
	);

	function change(next: boolean, details: ChangeDetails) {
		if (!next && [...checks.current].some((hasChanges) => hasChanges())) {
			details.cancel();
			setAsking(details);
			return;
		}
		setInnerOpen(next);
		onOpenChange?.(next, details);
	}

	return (
		<GuardContext value={guard}>
			<DialogPrimitive.Root open={open} onOpenChange={change} {...props}>
				{children}
				<DiscardQuestion
					open={asking !== null}
					onKeep={() => setAsking(null)}
					onDiscard={() => {
						if (!asking) return;
						discarded.current = true;
						setAsking(null);
						setInnerOpen(false);
						onOpenChange?.(false, asking);
					}}
				/>
			</DialogPrimitive.Root>
		</GuardContext>
	);
}

/**
 * Avisa a janela em volta de que há algo digitado. `form.Form` já faz isso; use só para campo fora de
 * formulário. Devolve a mesma pergunta, que passa a dizer "não" depois que a pessoa aceita descartar, ou
 * `null` se não estiver dentro de uma janela.
 */
function useUnsavedChanges(hasChanges: HasChanges): HasChanges | null {
	const guard = useContext(GuardContext);
	const latest = useRef(hasChanges);
	useEffect(() => {
		latest.current = hasChanges;
	});
	const check = useCallback(
		() => !guard?.wasDiscarded() && latest.current(),
		[guard],
	);
	useEffect(() => guard?.register(check), [guard, check]);
	return guard && check;
}

export { DiscardQuestion, GuardedDialog, useUnsavedChanges };
