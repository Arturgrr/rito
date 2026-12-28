import { parseEnv } from "@rito/env";
import { z } from "zod";

/** Só o servidor do app web lê isto. O navegador nunca sabe onde a API fica. */
const webEnv = z.object({
	/** Endereço da API na rede interna. */
	API_INTERNAL_URL: z
		.url({ protocol: /^https?$/ })
		.default("http://localhost:3000")
		.transform((value) => new URL(value)),
});

export function loadWebEnv() {
	return parseEnv(webEnv);
}
