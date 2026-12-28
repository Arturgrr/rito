import { z } from "zod";

/** Os 6 números do aplicativo. Muitos mostram com um espaço no meio. */
export const appCode = z
	.string()
	.regex(/^\s*\d{3}\s?\d{3}\s*$/, "O código tem 6 números.");

/** Senha nova, com a mesma regra do servidor. */
export const newPassword = z
	.string()
	.min(12, "Use pelo menos 12 caracteres.")
	.max(200, "Use até 200 caracteres.");
