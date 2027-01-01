const TAX_ID = new RegExp(
	[
		String.raw`(?<![\dA-Z]|\d[.\-/])[\dA-Z]{2}\.?[\dA-Z]{3}\.?[\dA-Z]{3}\s?/\s?[\dA-Z]{4}\s?[-–]?\s?\d{2}(?!\d)`,
		String.raw`(?<!\d|\d[.\-/])\d{14}(?!\d)`,
		String.raw`(?<!\d|\d[.\-/])\d{3}[.\-\s]?\d{3}[.\-\s]?\d{3}\s?[-–./]?\s?\d{2}(?!\d|[.\-/]\d)`,
	].join("|"),
	"gi",
);

/**
 * Troca CPF e CNPJ escritos em texto livre. Todo texto que vai para agente de IA passa por aqui.
 * Número de processo (20 dígitos ou formato CNJ) não é afetado.
 */
export function hideTaxIds(
	text: string,
	replacement: string | ((value: string) => string) = "[CPF/CNPJ oculto]",
): string {
	return text.replace(TAX_ID, (value) =>
		typeof replacement === "string" ? replacement : replacement(value),
	);
}
