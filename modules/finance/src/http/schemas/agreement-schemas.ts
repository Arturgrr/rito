import { civilDate } from "@rito/module-kit";
import { z } from "zod";
import { feeKind } from "../../usecases/agreements/agreement-terms.ts";
import { cents, names, positiveCents } from "./entry-schemas.ts";
import { installmentBase } from "./installment-schemas.ts";
import { paymentBase } from "./payment-schemas.ts";

export const terms = z.discriminatedUnion("kind", [
	z.object({
		kind: z.literal("fixed"),
		amountCents: positiveCents,
		dueOn: civilDate,
	}),
	z.object({
		kind: z.literal("installments"),
		amountCents: positiveCents.describe(
			"Total do contrato em centavos. As sobras da divisão vão, um centavo por vez, para as primeiras parcelas",
		),
		count: z.number().int().min(2).max(120),
		firstDueOn: civilDate,
	}),
	z.object({
		kind: z.literal("success_fee"),
		successFeeBps: z
			.number()
			.int()
			.min(1)
			.max(10_000)
			.describe("Pontos-base: 30% é 3000"),
	}),
	z.object({
		kind: z.literal("monthly"),
		amountCents: positiveCents.describe("Valor de cada mês, em centavos"),
		firstDueOn: civilDate,
		endsOn: civilDate.nullable().default(null),
	}),
]);

export const agreement = z.object({
	id: z.uuid(),
	clientId: z.uuid(),
	caseId: z.uuid().nullable(),
	...names,
	kind: feeKind,
	status: z.enum(["active", "closed"]),
	description: z.string(),
	notes: z.string().nullable(),
	amountCents: cents.nullable(),
	successFeeBps: z.number().int().nullable(),
	firstDueOn: civilDate.nullable(),
	endsOn: civilDate.nullable(),
});

export const agreementDetail = agreement.extend({
	installments: z.array(
		installmentBase.extend({ payments: z.array(paymentBase) }),
	),
});
