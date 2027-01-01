/**
 * Cabeçalhos das páginas. Só roda script do próprio Rito ou com o nonce deste pedido.
 * Estilo embutido é permitido porque Base UI e o aviso flutuante escrevem posição em `style`.
 */
export function pageHeaders(
	nonce: string,
	/** O recarregamento automático do Vite usa script embutido e WebSocket. */
	development: boolean,
): Record<string, string> {
	const policy = {
		"default-src": "'self'",
		"script-src": development
			? "'self' 'unsafe-inline'"
			: `'self' 'nonce-${nonce}'`,
		"style-src": "'self' 'unsafe-inline'",
		"img-src": "'self' data: blob:",
		"font-src": "'self'",
		"connect-src": development ? "'self' ws:" : "'self'",
		// PDF aberto dentro da tela.
		"frame-src": "'self' blob:",
		"object-src": "'none'",
		"base-uri": "'none'",
		"form-action": "'self'",
		"frame-ancestors": "'none'",
	};
	return {
		"content-security-policy": Object.entries(policy)
			.map(([name, value]) => `${name} ${value}`)
			.join("; "),
		"referrer-policy": "same-origin",
		"x-content-type-options": "nosniff",
		"x-frame-options": "DENY",
		"permissions-policy": "camera=(), microphone=(), geolocation=()",
		"cross-origin-opener-policy": "same-origin",
		// O nonce é de uso único, e a tela não pode reaparecer do cache depois de sair.
		"cache-control": "no-store",
	};
}
