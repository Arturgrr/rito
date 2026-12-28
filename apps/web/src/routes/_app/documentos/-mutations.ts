import { toast } from "@rito/ui/components/toast";
import { useMutation, useQueryClient } from "@tanstack/react-query";

/** Ação sobre um documento. Dando certo ou não, a tela relê: o motivo da falha pode ser ela estar velha. */
export function useDocumentAction<Input = void>(
	mutationFn: (input: Input) => Promise<unknown>,
	success: string,
) {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn,
		onSuccess: () => {
			toast.success(success);
		},
		onSettled: () => queryClient.invalidateQueries({ queryKey: ["documents"] }),
	});
}

/** Busca o arquivo e só então entrega ao navegador, para uma falha virar aviso e não um arquivo quebrado. */
export function useDownload() {
	return useMutation({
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
