import { Notice } from "@rito/ui/components/notice";
import type { ComponentProps, ReactNode } from "react";
import { errorMessage, isSignedOut } from "@/lib/api.ts";

/**
 * Falha ao salvar, nas telas de dentro do Rito. Sem erro, não mostra nada.
 *
 * Sessão vencida também não aparece aqui: ou a pessoa já foi para o login, ou `SessionExpired` está na tela
 * dizendo o que fazer.
 */
export function ErrorNotice({
	error,
	children,
	...props
}: {
	error: unknown;
	/** No lugar da mensagem da API. */
	children?: ReactNode;
} & Omit<ComponentProps<typeof Notice>, "tone" | "children">) {
	if (!error || isSignedOut(error)) return null;
	return (
		<Notice tone="danger" {...props}>
			{children ?? errorMessage(error)}
		</Notice>
	);
}
