import { ApiError, createApiClient } from "@rito/api-client";

export { ApiError, unwrap } from "@rito/api-client";

/** Use sempre com `unwrap`: `unwrap(api.GET("/identity/me"))`. */
export const api = createApiClient();

/** A API não reconheceu a sessão: venceu, ou foi encerrada em outro aparelho. */
export function isSignedOut(error: unknown): boolean {
	return error instanceof ApiError && error.code === "unauthenticated";
}

/** Texto para mostrar à pessoa, qualquer que seja o erro. */
export function errorMessage(error: unknown): string {
	return error instanceof ApiError
		? error.message
		: "Algo deu errado. Tente de novo em instantes.";
}
