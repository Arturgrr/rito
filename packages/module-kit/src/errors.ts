export const errorStatus = {
	invalid_input: 400,
	unauthenticated: 401,
	two_factor_required: 403,
	human_required: 403,
	forbidden: 403,
	not_found: 404,
	conflict: 409,
	unprocessable: 422,
	rate_limited: 429,
	external_unavailable: 503,
} as const;

export type ErrorCode = keyof typeof errorStatus;

/** Erro previsto. A mensagem aparece para o usuário: português simples, sem dado sensível. */
export class AppError extends Error {
	override name = "AppError";
	readonly code: ErrorCode;
	readonly details: Record<string, unknown> | undefined;

	constructor(
		code: ErrorCode,
		message: string,
		details?: Record<string, unknown>,
		options?: ErrorOptions,
	) {
		super(message, options);
		this.code = code;
		this.details = details;
	}

	get status(): number {
		return errorStatus[this.code];
	}
}

export function notFound(what: string): AppError {
	return new AppError(
		"not_found",
		`${what}: não encontramos este item. Ele pode ter sido removido.`,
	);
}
