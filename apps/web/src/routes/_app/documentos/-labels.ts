import type { DocumentKind, DocumentStatus } from "./-queries.ts";

export const STATUS: Record<
	DocumentStatus,
	{ label: string; tone: "neutral" | "info" | "success" }
> = {
	draft: { label: "Rascunho", tone: "neutral" },
	approved: { label: "Aprovado", tone: "info" },
	filed: { label: "Protocolado", tone: "success" },
};

export const KIND: Record<DocumentKind, string> = {
	initial_petition: "Petição inicial",
	defense: "Contestação",
	reply: "Réplica",
	motion: "Petição",
	appeal: "Recurso",
	power_of_attorney: "Procuração",
	contract: "Contrato",
	notice: "Notificação",
	opinion: "Parecer",
	other: "Outro",
};

export const KINDS = Object.entries(KIND).map(([value, label]) => ({
	value,
	label,
}));

export function isKind(value: string | null): value is DocumentKind {
	return value !== null && Object.hasOwn(KIND, value);
}
