import { DiscardQuestion } from "@rito/ui/components/discard-guard";
import { useBlocker } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { z } from "zod";
import { useMe } from "@/lib/session.ts";
import { registerTypedText } from "@/lib/typed-text.ts";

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

/** Se a sessão vencer com `hasText`, a tela fica e avisa. `form.Form` já faz isso; use em campo solto. */
export function useTypedText(hasText: boolean) {
	const latest = useRef(hasText);
	useEffect(() => {
		latest.current = hasText;
	});
	useEffect(() => registerTypedText(() => latest.current), []);
}

/** Guarda o texto não salvo ao trocar de tela, fechar ou recarregar a página e quando a sessão vence. */
export function LeaveGuard({
	dirty,
	onDiscard,
}: {
	dirty: boolean;
	onDiscard: () => void;
}) {
	useTypedText(dirty);
	const { status, proceed, reset } = useBlocker({
		shouldBlockFn: () => dirty,
		enableBeforeUnload: () => dirty,
		withResolver: true,
	});
	return (
		<DiscardQuestion
			open={status === "blocked"}
			onKeep={() => reset?.()}
			onDiscard={() => {
				onDiscard();
				proceed?.();
			}}
		/>
	);
}
