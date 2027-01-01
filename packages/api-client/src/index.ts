import createClient from "openapi-fetch";
import type { paths } from "./schema.d.ts";

export { ApiError, unwrap } from "./error.ts";
export type { components, paths } from "./schema.d.ts";

/** Cliente tipado da API, gerado do OpenAPI do servidor (`pnpm openapi:generate`). */
export function createApiClient(options: { baseUrl?: string } = {}) {
	return createClient<paths>({
		baseUrl: options.baseUrl ?? "/api/v1",
		credentials: "same-origin",
	});
}
