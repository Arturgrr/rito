import {
	createCsrfMiddleware,
	createMiddleware,
	createStart,
} from "@tanstack/react-start";
import { pageHeaders } from "./server/page-headers.ts";

const securityHeaders = createMiddleware().server(async ({ next }) => {
	const nonce = btoa(
		String.fromCharCode(...crypto.getRandomValues(new Uint8Array(18))),
	);
	const result = await next({ context: { nonce } });
	const headers = pageHeaders(nonce, import.meta.env.DEV);
	for (const [name, value] of Object.entries(headers)) {
		result.response.headers.set(name, value);
	}
	return result;
});

export const startInstance = createStart(() => ({
	// O servidor entrega só a moldura da página. Dado do escritório é buscado pelo navegador.
	defaultSsr: false,
	requestMiddleware: [
		securityHeaders,
		createCsrfMiddleware({ filter: (ctx) => ctx.handlerType === "serverFn" }),
	],
}));
