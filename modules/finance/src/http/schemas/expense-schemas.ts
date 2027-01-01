import { civilDate } from "@rito/module-kit";
import { z } from "zod";
import { cents, names } from "./entry-schemas.ts";

export const expense = z.object({
	id: z.uuid(),
	description: z.string(),
	amountCents: cents,
	spentOn: civilDate,
	clientId: z.uuid().nullable(),
	caseId: z.uuid().nullable(),
	...names,
	reimbursable: z.boolean(),
	cancelledAt: z.iso.datetime().nullable(),
	cancelReason: z.string().nullable(),
});
