import type { CaseArea, CaseStatus, Proceeding } from "./-queries.ts";

export const AREA: Record<CaseArea, string> = {
	civil: "Cível",
	family: "Família",
	succession: "Sucessões",
	consumer: "Consumidor",
	labor: "Trabalhista",
	social_security: "Previdenciário",
	criminal: "Criminal",
	tax: "Tributário",
	business: "Empresarial",
	administrative: "Administrativo",
	real_estate: "Imobiliário",
	other: "Outra",
};

export const STATUS: Record<
	CaseStatus,
	{ label: string; tone: "neutral" | "info" | "warning" }
> = {
	prospect: { label: "Consulta", tone: "neutral" },
	active: { label: "Em andamento", tone: "info" },
	suspended: { label: "Suspenso", tone: "warning" },
	closed: { label: "Encerrado", tone: "neutral" },
};

export const INSTANCE: Record<NonNullable<Proceeding["instance"]>, string> = {
	first: "1ª instância",
	second: "2ª instância",
	superior: "Tribunal superior",
};

const optionsOf = (labels: Record<string, string>) =>
	Object.entries(labels).map(([value, label]) => ({ value, label }));

export const AREA_OPTIONS = optionsOf(AREA);
export const INSTANCE_OPTIONS = optionsOf(INSTANCE);
