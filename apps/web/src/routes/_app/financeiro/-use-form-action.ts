import { useState } from "react";
import { errorMessage } from "@/lib/api.ts";
import { useDecision } from "@/lib/use-decision.ts";
import { financeKey } from "./-queries.ts";

/** Envio de um formulário em janela: dando certo, fecha; falhando, fica aberta com o erro e o que foi digitado. */
export function useFormAction(onDone: () => void) {
	const decide = useDecision(financeKey);
	const [error, setError] = useState<string>();
	return {
		error,
		async submit(work: () => Promise<unknown>, success: string) {
			setError(undefined);
			try {
				await decide(work, success);
				onDone();
			} catch (cause) {
				setError(errorMessage(cause));
			}
		},
	};
}
