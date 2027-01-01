import { AppError } from "@rito/module-kit";

export type Outcome = "sent" | "cancelled" | { error: string; retry: boolean };

/** Vai para a tela de envios: só frase nossa, sem código entre parênteses. O erro inteiro fica no log. */
export function reasonOf(error: unknown): string {
	if (error instanceof AppError) return error.message;
	const message = error instanceof Error ? error.message : "";
	return /^O serviço de (?:e-mail|push) /.test(message)
		? message.replace(/ \([^)]*\)/g, "")
		: "O envio falhou por um problema no Rito.";
}
