import { useState } from "react";

/** Uma chave por formulário aberto: se a resposta se perder, tentar de novo não lança duas vezes. */
export function useSubmissionKey(): string {
	const [key] = useState(() => crypto.randomUUID());
	return key;
}
