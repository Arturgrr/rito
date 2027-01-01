/**
 * Consulta da URL sem o JSON padrão do TanStack Router: `?page=2&tipo=a&tipo=b`.
 * Além de mais legível, é obrigatório para o login de agentes: o Better Auth assina a consulta
 * com chaves repetidas, e reescrevê-las como JSON invalidaria a assinatura.
 *
 * Tudo chega como texto (ou lista de textos); converta em `validateSearch` com `z.coerce`.
 */
export function parseSearch(text: string): Record<string, string | string[]> {
	const params = new URLSearchParams(text);
	const result: Record<string, string | string[]> = {};
	for (const key of new Set(params.keys())) {
		const values = params.getAll(key);
		result[key] = values.length > 1 ? values : (values[0] ?? "");
	}
	return result;
}

export function stringifySearch(search: Record<string, unknown>): string {
	const params = new URLSearchParams();
	for (const [key, value] of Object.entries(search)) {
		for (const item of Array.isArray(value) ? value : [value]) {
			if (item !== undefined && item !== null) {
				params.append(key, String(item));
			}
		}
	}
	const text = params.toString();
	return text ? `?${text}` : "";
}
