import { civilDate } from "@rito/module-kit";
import { z } from "zod";
import { MAX_CENTS } from "../../usecases/money.ts";

export const positiveCents = z
	.number()
	.int()
	.min(1)
	.max(MAX_CENTS)
	.describe("Valor inteiro em centavos: R$ 10,50 é 1050");
export const cents = z.number().int().min(0);
export const description = z.string().trim().min(2).max(200);
export const notes = z.string().trim().min(1).max(2000).nullable();
export const reason = z.string().trim().min(3).max(500);
export const idempotencyKey = z
	.uuid()
	.describe(
		"Gere uma por formulário e mantenha ao reenviar: a repetição devolve o registro original. A mesma chave com dados diferentes é recusada",
	);
export const reasonBody = z.object({ reason });

export const names = {
	clientName: z.string().nullable(),
	caseTitle: z.string().nullable(),
};

export const byClientAndCase = {
	clientId: z.uuid().optional(),
	caseId: z.uuid().optional(),
};
export const byPeriod = {
	from: civilDate.optional(),
	to: civilDate.optional(),
};
