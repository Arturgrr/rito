const UNREACHABLE = "O Rito não respondeu. Tente de novo em instantes.";
const OFFLINE = "Sem conexão com o Rito. Confira sua internet e tente de novo.";

/** Toda falha da API vira isto. `message` já está em português e pode ir para a tela. */
export class ApiError extends Error {
	override name = "ApiError";
	/** `code` do servidor, ou `offline` / `unreachable` quando nem houve resposta dele. */
	readonly code: string;
	/** 0 quando não houve resposta. */
	readonly status: number;
	readonly requestId: string | null;
	readonly details: Record<string, unknown> | null;

	constructor(input: {
		code: string;
		message: string;
		status: number;
		requestId?: string | null;
		details?: Record<string, unknown> | null;
		cause?: unknown;
	}) {
		super(input.message, { cause: input.cause });
		this.code = input.code;
		this.status = input.status;
		this.requestId = input.requestId ?? null;
		this.details = input.details ?? null;
	}
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function toApiError(body: unknown, status: number): ApiError {
	if (
		!isRecord(body) ||
		typeof body.code !== "string" ||
		typeof body.message !== "string"
	) {
		return new ApiError({ code: "unreachable", message: UNREACHABLE, status });
	}
	return new ApiError({
		code: body.code,
		message: body.message,
		status,
		requestId: typeof body.requestId === "string" ? body.requestId : null,
		details: isRecord(body.details) ? body.details : null,
	});
}

interface Result {
	data?: unknown;
	error?: unknown;
	response: Response;
}

/**
 * Devolve o corpo da resposta ou lança `ApiError`:
 * `const me = await unwrap(api.GET("/identity/me"))`.
 */
export async function unwrap<Answer extends Result>(
	request: Promise<Answer>,
): Promise<Extract<Answer, { error?: never }>["data"]> {
	let result: Answer;
	try {
		result = await request;
	} catch (cause) {
		// Pedido cancelado não é falha: quem cancelou precisa receber o motivo original.
		if (cause instanceof DOMException && cause.name === "AbortError")
			throw cause;
		// Resposta que não é JSON (página de erro de um proxy) cai aqui como SyntaxError.
		throw cause instanceof SyntaxError
			? new ApiError({
					code: "unreachable",
					message: UNREACHABLE,
					status: 0,
					cause,
				})
			: new ApiError({ code: "offline", message: OFFLINE, status: 0, cause });
	}
	if (!result.response.ok) {
		throw toApiError(result.error, result.response.status);
	}
	return result.data;
}
