import { AppError } from "@rito/module-kit";

/**
 * Falha prevista de uma fonte do tribunal. Nunca quer dizer "não há novidade". A mensagem aparece na
 * tela e para o agente: sem número de processo, sem OAB e sem chave.
 */
export class SourceError extends Error {
	override name = "SourceError";
	/** Vale tentar de novo já, dentro da mesma consulta. */
	readonly retryable: boolean;
	/** O serviço inteiro está mal (rede, 5xx, 429), e não só este pedido. */
	readonly outage: boolean;
	readonly httpStatus: number | undefined;

	constructor(
		message: string,
		options: ErrorOptions & {
			retryable?: boolean;
			outage?: boolean;
			httpStatus?: number | undefined;
		} = {},
	) {
		super(message, options);
		this.retryable = options.retryable ?? false;
		this.outage = options.outage ?? false;
		this.httpStatus = options.httpStatus;
	}
}

/** Nem chegou a consultar: a fonte está em pausa por causa de falhas de outras consultas. */
export class SourcePaused extends SourceError {
	override name = "SourcePaused";
}

export const isOutage = (error: unknown) =>
	error instanceof SourceError && error.outage;

/** O tribunal recusou este pedido em particular. */
export const isRefusal = (error: unknown) =>
	error instanceof SourceError &&
	[400, 404, 422].includes(error.httpStatus ?? 0);

export const isExpectedFailure = (error: unknown): error is Error =>
	error instanceof SourceError || error instanceof AppError;

/** `null` se deu certo. Só sobe erro do próprio Rito e fonte em pausa. */
export async function attempt(
	work: () => Promise<void>,
): Promise<SourceError | null> {
	try {
		await work();
		return null;
	} catch (error) {
		if (!(error instanceof SourceError) || error instanceof SourcePaused) {
			throw error;
		}
		return error;
	}
}
