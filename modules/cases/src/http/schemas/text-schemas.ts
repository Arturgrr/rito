import { z } from "zod";

/** Campo de texto que a tela pode mandar vazio: vazio e `null` são a mesma coisa. */
export const optionalText = (max: number) =>
	z
		.string()
		.trim()
		.max(max)
		.transform((value) => value || null)
		.nullish();
