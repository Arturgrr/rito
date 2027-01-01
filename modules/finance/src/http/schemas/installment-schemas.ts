import { civilDate } from "@rito/module-kit";
import { z } from "zod";
import { cents, names } from "./entry-schemas.ts";

export const installmentBase = z.object({
	id: z.uuid(),
	agreementId: z.uuid(),
	clientId: z.uuid(),
	caseId: z.uuid().nullable(),
	description: z.string(),
	number: z.number().int(),
	amountCents: cents,
	paidCents: cents,
	openCents: cents.describe("Quanto falta receber"),
	dueOn: civilDate,
	paidOn: civilDate.nullable(),
	status: z.enum(["open", "overdue", "paid", "cancelled"]),
	cancelReason: z.string().nullable(),
});
export const installment = installmentBase.extend(names);
