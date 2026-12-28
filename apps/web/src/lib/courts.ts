import { STATES } from "./states.ts";

const range = (prefix: string, name: string, count: number) =>
	Array.from({ length: count }, (_, index) => ({
		value: `${prefix}${index + 1}`,
		label: `${prefix}${index + 1}`,
		description: `${name} da ${index + 1}ª Região`,
	}));

/** Os que o escritório mais usa vêm primeiro. As siglas são as mesmas do DJEN, sem hífen. */
export const COURTS: readonly {
	value: string;
	label: string;
	description: string;
}[] = [
	{
		value: "TJMG",
		label: "TJMG",
		description: "Tribunal de Justiça de Minas Gerais",
	},
	{
		value: "TRT3",
		label: "TRT3",
		description: "Tribunal Regional do Trabalho da 3ª Região (Minas Gerais)",
	},
	{
		value: "TRF6",
		label: "TRF6",
		description: "Tribunal Regional Federal da 6ª Região (Minas Gerais)",
	},
	{
		value: "STJ",
		label: "STJ",
		description: "Superior Tribunal de Justiça",
	},
	{
		value: "TST",
		label: "TST",
		description: "Tribunal Superior do Trabalho",
	},
	{
		value: "STF",
		label: "STF",
		description: "Supremo Tribunal Federal",
	},
	{
		value: "TREMG",
		label: "TREMG",
		description: "Tribunal Regional Eleitoral de Minas Gerais",
	},
	{
		value: "TJMMG",
		label: "TJMMG",
		description: "Tribunal de Justiça Militar de Minas Gerais",
	},
	{
		value: "TSE",
		label: "TSE",
		description: "Tribunal Superior Eleitoral",
	},
	{ value: "STM", label: "STM", description: "Superior Tribunal Militar" },
	{ value: "CNJ", label: "CNJ", description: "Conselho Nacional de Justiça" },
	...STATES.filter(({ value }) => value !== "MG").map(({ value }) => ({
		value: value === "DF" ? "TJDFT" : `TJ${value}`,
		label: value === "DF" ? "TJDFT" : `TJ${value}`,
		description: `Tribunal de Justiça (${value})`,
	})),
	...range("TRT", "Tribunal Regional do Trabalho", 24).filter(
		({ value }) => value !== "TRT3",
	),
	...range("TRF", "Tribunal Regional Federal", 5),
	...STATES.filter(({ value }) => value !== "MG").map(({ value }) => ({
		value: `TRE${value}`,
		label: `TRE${value}`,
		description: `Tribunal Regional Eleitoral (${value})`,
	})),
	{
		value: "TJMRS",
		label: "TJMRS",
		description: "Tribunal de Justiça Militar do Rio Grande do Sul",
	},
	{
		value: "TJMSP",
		label: "TJMSP",
		description: "Tribunal de Justiça Militar de São Paulo",
	},
];

/** Opção para mostrar um tribunal já escolhido, mesmo que a sigla não esteja na lista. */
export function courtOption(code: string) {
	return (
		COURTS.find((court) => court.value === code) ?? { value: code, label: code }
	);
}
