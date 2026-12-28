const HOME = "/hoje";

/**
 * Para onde ir depois do login. Só aceita caminho do próprio Rito: um link de fora com
 * `?voltar=https://site-falso` não pode levar a pessoa para outro lugar.
 */
export function safeReturnPath(value: unknown): string {
	if (typeof value !== "string" || !value.startsWith("/")) return HOME;
	const base = "http://rito.invalid";
	// O parser de URL é o mesmo do navegador: resolve `//`, `/\` e quebras de linha escondidas.
	const url = URL.parse(value, base);
	if (!url || url.origin !== base || url.pathname.startsWith("/api/")) {
		return HOME;
	}
	return `${url.pathname}${url.search}${url.hash}`;
}
