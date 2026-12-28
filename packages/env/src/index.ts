import { z } from "zod";

/** Coolify e Docker mandam variável não preenchida como string vazia; aqui ela conta como ausente. */
function withoutBlanks(source: Record<string, string | undefined>) {
	return Object.fromEntries(
		Object.entries(source).filter(([, value]) => value?.trim()),
	);
}

export class InvalidEnvError extends Error {
	override name = "InvalidEnvError";
}

/**
 * Valida variáveis de ambiente com Zod. O erro lista só nome e motivo, nunca o valor recebido:
 * ele vai para o log e o valor pode ser um segredo.
 */
export function parseEnv<Schema extends z.ZodType>(
	schema: Schema,
	source: Record<string, string | undefined> = process.env,
): z.output<Schema> {
	const result = schema.safeParse(withoutBlanks(source));
	if (result.success) return result.data;
	const problems = result.error.issues.map(
		(issue) => `  - ${issue.path.join(".") || "(geral)"}: ${issue.message}`,
	);
	throw new InvalidEnvError(
		`Variáveis de ambiente inválidas:\n${problems.join("\n")}`,
	);
}

export const envBoolean = z
	.enum(["true", "false", "1", "0"])
	.transform((value) => value === "true" || value === "1");

export const envPort = z.coerce.number().int().min(1).max(65535);

export const envSecret = z.string().min(32, "use pelo menos 32 caracteres");
