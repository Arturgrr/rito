import { z } from "zod";

export const state = z.enum(
	// biome-ignore format: a lista é mais fácil de conferir em poucas linhas
	["AC", "AL", "AP", "AM", "BA", "CE", "DF", "ES", "GO", "MA", "MT", "MS", "MG", "PA",
	 "PB", "PR", "PE", "PI", "RJ", "RN", "RS", "RO", "RR", "SC", "SP", "SE", "TO"],
	"Escolha o estado.",
);

export const STATES = state.options.map((value) => ({ value, label: value }));
