import { toast } from "@rito/ui/components/toast";
import {
	type QueryKey,
	useMutation,
	useQueryClient,
} from "@tanstack/react-query";
import { ApiError, errorMessage, isSignedOut } from "./api.ts";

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
	});
	return async function decide(
		work: () => Promise<unknown>,
		success: string,
	): Promise<boolean> {
		const refresh = () => queryClient.invalidateQueries({ queryKey });
		try {
			await mutateAsync(work);
		} catch (error) {
			// Sessão vencida já tem o seu aviso, ou levou ao login.
			if (!isSignedOut(error)) toast.error(errorMessage(error));
			// Sem resposta do servidor, a ação pode ter sido gravada: a lista é refeita também aqui. Com ele fora
			// do ar isso demora, e a pessoa não espera por isso para saber que falhou.
			const refreshed = refresh();
			if (!(error instanceof ApiError && error.status === 409)) throw error;
			await refreshed;
			return false;
		}
		toast.success(success);
		await refresh();
		return true;
	};
}
