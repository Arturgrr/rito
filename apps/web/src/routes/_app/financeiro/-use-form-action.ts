import { useDecision } from "@/lib/use-decision.ts";
import { financeKey } from "./-queries.ts";

/**
 * Envio de um formulário em janela: dando certo, fecha. Se falhar, `useDecision` já avisou e o erro sobe
 * até o formulário, que fica aberto com o que foi digitado.
 */
export function useFormAction(onDone: () => void) {
	const decide = useDecision(financeKey);
	return async function submit(work: () => Promise<unknown>, success: string) {
		await decide(work, success);
		onDone();
	};
}
