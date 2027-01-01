const LABELS: Record<string, string> = {
	"rito:read":
		"Consultar o escritório: casos, clientes, prazos, publicações e documentos",
	"rito:draft":
		"Acrescentar rascunhos, notas e propostas, que só valem se você aprovar",
	offline_access: "Continuar conectado até você desconectar",
	openid: "Saber qual é a sua conta",
	profile: "Ver seu nome",
};

const ORDER = Object.keys(LABELS);

/** Permissões em palavras simples, da mais para a menos importante. */
export function describeScopes(scopes: readonly string[]): string[] {
	return (
		[...new Set(scopes)]
			// Desconhecida (-1) vem primeiro: a pessoa precisa ver que há algo fora do comum.
			.sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b))
			.map((scope) => LABELS[scope] ?? `Permissão desconhecida: ${scope}`)
	);
}
