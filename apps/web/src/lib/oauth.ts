/**
 * Pedido de conexão de um agente (ChatGPT, Codex).
 *
 * O Better Auth manda a pessoa para `/entrar` ou `/conectar-agente` com a consulta original
 * assinada (`sig`, `exp`, `ba_param`). Ela precisa voltar inteira em `oauth_query`, no login, na
 * verificação do código ou na autorização; a resposta traz `url`, o próximo passo.
 */
export interface AgentRequest {
	/** Texto exato para devolver ao servidor. */
	query: string;
	clientId: string;
	/** Site que vai receber o acesso. */
	redirectHost: string;
	scopes: string[];
}

export function readAgentRequest(search: string): AgentRequest | null {
	const params = new URLSearchParams(search);
	const signedNames = new Set(params.getAll("ba_param"));
	if (!params.has("sig") || signedNames.size === 0) return null;
	// Parâmetro que não foi assinado (um `utm_source`, por exemplo) invalidaria a assinatura.
	const signed = new URLSearchParams();
	for (const [name, value] of params) {
		if (name === "sig" || name === "ba_param" || signedNames.has(name)) {
			signed.append(name, value);
		}
	}
	const clientId = signed.get("client_id");
	const redirect = URL.parse(signed.get("redirect_uri") ?? "");
	if (!clientId || !redirect) return null;
	return {
		query: signed.toString(),
		clientId,
		redirectHost: redirect.host || redirect.protocol.replace(":", ""),
		scopes: (signed.get("scope") ?? "").split(" ").filter(Boolean),
	};
}

const SCRIPT_SCHEMES = new Set([
	"javascript:",
	"data:",
	"vbscript:",
	"blob:",
	"file:",
]);

/** Segue o próximo passo dado pelo servidor. Programas instalados usam endereço próprio (`app://`). */
export function followAgentRedirect(url: string): void {
	const target = new URL(url, window.location.origin);
	if (SCRIPT_SCHEMES.has(target.protocol)) {
		throw new Error("unsafe redirect scheme");
	}
	window.location.assign(target.href);
}
