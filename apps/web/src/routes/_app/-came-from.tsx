import { useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { BackLink } from "@/components/back-link.tsx";

/** Telas que têm link para um caso, documento ou contrato, e como chamar cada uma na volta. */
const PLACES: readonly [RegExp, string][] = [
	[/^\/hoje$/, "Hoje"],
	[/^\/agenda$/, "Agenda"],
	[/^\/prazos$/, "Prazos"],
	[/^\/publicacoes$/, "Publicações"],
	[/^\/casos$/, "Casos"],
	[/^\/casos\/(?!novo$)[^/]+$/, "Caso"],
	[/^\/clientes\/[^/]+$/, "Cliente"],
	[/^\/documentos$/, "Documentos"],
	[/^\/financeiro$/, "Financeiro"],
	[/^\/financeiro\/recebidos$/, "Recebidos"],
	[/^\/financeiro\/contratos$/, "Contratos"],
];

export interface Origin {
	to: string;
	search?: Record<string, unknown>;
	label: string;
}

/**
 * De onde a pessoa veio, com os filtros e a página da lista. Chame no componente da rota: ele não desmonta
 * quando só a busca do endereço muda. É `list` se o endereço foi aberto direto ou recarregado.
 */
export function useOrigin(list: Origin): Origin {
	const router = useRouter();
	const [origin] = useState(() => {
		// Enquanto a tela nova monta, o roteador ainda guarda aqui o endereço anterior.
		const previous = router.state.resolvedLocation;
		if (!previous) return null;
		const pathname = previous.pathname.replace(/(?<=.)\/$/, "");
		const label = PLACES.find(([place]) => place.test(pathname))?.[1];
		return label ? { to: pathname, search: previous.search, label } : null;
	});
	return origin ?? list;
}

export function BackToOrigin({ to, search, label }: Origin) {
	return (
		<BackLink to={to} search={search ?? {}}>
			{label}
		</BackLink>
	);
}
