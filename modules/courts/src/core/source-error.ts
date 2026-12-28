import { AppError } from "@rito/module-kit";

/**
 * Falha prevista de uma fonte do tribunal. Nunca quer dizer "não há novidade". A mensagem aparece na
 * tela e para o agente: sem número de processo, sem OAB e sem chave.
 */
export class SourceError extends Error {
	override name = "SourceError";
	/** Vale tentar de novo já, dentro da mesma consulta. */
	readonly retryable: boolean;

	readonly httpStatus: number | undefined;

	constructor(
		message: string,
		retryable: boolean,
		options: ErrorOptions & { httpStatus?: number } = {},
	) {
		super(message, options);
		this.retryable = retryable;
		this.httpStatus = options.httpStatus;
	}
}

export const isExpectedFailure = (error: unknown): error is Error =>
	error instanceof SourceError || error instanceof AppError;
