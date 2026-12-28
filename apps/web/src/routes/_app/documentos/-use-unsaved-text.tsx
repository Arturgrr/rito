import {
	AlertDialog,
	AlertDialogContent,
} from "@rito/ui/components/alert-dialog";
import { Button } from "@rito/ui/components/button";
import { DialogFooter } from "@rito/ui/components/dialog";
import { useBlocker } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { z } from "zod";
import { useMe } from "@/lib/session.ts";

const backup = z.object({
	text: z.string(),
	/** Versão de que o texto partiu. */
	base: z.number().int(),
	savedAt: z.string(),
});
export type Backup = z.output<typeof backup>;

const PREFIX = "rito:texto-nao-salvo:";

/**
 * Cópia do texto que ainda não foi salvo, para sobreviver ao login vencido ou à página recarregada.
 * Fica só nesta aba (`sessionStorage`), separada por pessoa, e some ao salvar ou descartar.
 */
export function useBackup(document: string) {
	const { user } = useMe();
	const key = `${PREFIX}${user.id}:${document}`;
	const [recovered] = useState(() => read(key));
	return {
		recovered,
		keep(text: string, base: number) {
			try {
				sessionStorage.setItem(
					key,
					JSON.stringify({
						text,
						base,
						savedAt: new Date().toISOString(),
					} satisfies Backup),
				);
			} catch {
				// Sem espaço ou bloqueado: o aviso ao sair da página continua valendo.
			}
		},
		clear() {
			try {
				sessionStorage.removeItem(key);
			} catch {
				// Se nem dá para apagar, também não havia cópia.
			}
		},
	};
}

function read(key: string): Backup | null {
	try {
		return backup.parse(JSON.parse(sessionStorage.getItem(key) ?? "null"));
	} catch {
		return null;
	}
}

/** Pergunta antes de sair com texto não salvo, também ao fechar ou recarregar a página. */
export function LeaveGuard({
	dirty,
	onDiscard,
}: {
	dirty: boolean;
	onDiscard: () => void;
}) {
	const { status, proceed, reset } = useBlocker({
		shouldBlockFn: () => dirty,
		enableBeforeUnload: () => dirty,
		withResolver: true,
	});
	const [open, setOpen] = useState(false);
	useEffect(() => setOpen(status === "blocked"), [status]);
	return (
		<AlertDialog
			open={open}
			onOpenChange={(next) => {
				if (!next) reset?.();
			}}
		>
			<AlertDialogContent
				title="Sair sem salvar?"
				description="O que você escreveu depois da última versão salva será perdido."
			>
				<DialogFooter>
					<Button
						variant="destructive"
						onClick={() => {
							onDiscard();
							proceed?.();
						}}
					>
						Sair sem salvar
					</Button>
					<Button onClick={() => reset?.()}>Continuar escrevendo</Button>
				</DialogFooter>
			</AlertDialogContent>
		</AlertDialog>
	);
}
