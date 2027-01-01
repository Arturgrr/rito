import handler, { createServerEntry } from "@tanstack/react-start/server-entry";
import { loadWebEnv } from "./server/env.ts";
import { isApiPath, proxyToApi } from "./server/proxy.ts";

const env = loadWebEnv();

/** O `ip` é do srvx, o servidor HTTP do Nitro: o endereço da conexão, não de um cabeçalho. */
function peerOf(request: Request): string | undefined {
	return "ip" in request && typeof request.ip === "string"
		? request.ip
		: undefined;
}

/** Única porta pública: a API e o MCP são repassados, o resto é tela. */
export default createServerEntry({
	fetch(request, options) {
		if (isApiPath(new URL(request.url).pathname)) {
			return proxyToApi(request, {
				apiUrl: env.API_INTERNAL_URL,
				peer: peerOf(request),
			});
		}
		return handler.fetch(request, options);
	},
});
