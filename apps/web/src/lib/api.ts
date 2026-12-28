import { ApiError, createApiClient } from "@rito/api-client";

export { ApiError, unwrap } from "@rito/api-client";

/** Use sempre com `unwrap`: `unwrap(api.GET("/identity/me"))`. */
export const api = createApiClient();

/** Texto para mostrar à pessoa, qualquer que seja o erro. */
export function errorMessage(error: unknown): string {
	return error instanceof ApiError
		? error.message
		: "Algo deu errado. Tente de novo em instantes.";
}
