import { toast } from "@rito/ui/components/toast";
import {
	type QueryKey,
	useMutation,
	useQueryClient,
} from "@tanstack/react-query";
import { ApiError, errorMessage } from "./api.ts";

/**
 * Ação de uma pessoa sobre algo que pode ter mudado enquanto ela olhava.
 *
 * Se a API recusar por conflito, avisa, busca o estado atual e termina: a janela fecha e a pessoa vê o que
 * mudou antes de tentar de novo. Outra falha avisa e sobe, para a janela continuar aberta. O aviso de erro já
 * sai daqui: quem chama não mostra outro. Devolve `false` se foi recusada por conflito.
 */
export function useDecision(queryKey: QueryKey) {
	const queryClient = useQueryClient();
	const { mutateAsync } = useMutation({
		meta: { inlineError: true },
		mutationFn: (work: () => Promise<unknown>) => work(),
		// Também na falha: sem resposta do servidor, a ação pode ter sido gravada.
		onSettled: () => queryClient.invalidateQueries({ queryKey }),
	});
	return async function decide(
		work: () => Promise<unknown>,
		success: string,
	): Promise<boolean> {
		try {
			await mutateAsync(work);
			toast.success(success);
			return true;
		} catch (error) {
			toast.error(errorMessage(error));
			if (!(error instanceof ApiError && error.status === 409)) throw error;
			return false;
		}
	};
}
