import { useMutation } from "@tanstack/react-query";
import { useDecision } from "@/lib/use-decision.ts";

/** Ação sobre um documento. Dando certo ou não, a tela relê: o motivo da falha pode ser ela estar velha. */
export function useDocumentAction<Input = void>(
	work: (input: Input) => Promise<unknown>,
	success: string,
) {
	const decide = useDecision(["documents"]);
	return (input: Input) => decide(() => work(input), success);
}

/** Busca o arquivo e só então entrega ao navegador, para uma falha virar aviso e não um arquivo quebrado. */
export function useDownload() {
	return useMutation({
		meta: { inlineError: true },
		async mutationFn({
			load,
			name,
		}: {
			load: () => Promise<Blob>;
			name: string;
		}) {
			const url = URL.createObjectURL(await load());
			const link = document.createElement("a");
			link.href = url;
			link.download = name;
			link.click();
			// O Safari ainda está lendo o endereço quando o clique retorna.
			setTimeout(() => URL.revokeObjectURL(url), 60_000);
		},
	});
}
