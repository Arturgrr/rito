import { civilDate } from "@rito/module-kit";
import { z } from "zod";
import { paymentMethod } from "../../usecases/payments/payment-views.ts";
import { cents } from "./entry-schemas.ts";

export const paymentBase = z.object({
	id: z.uuid(),
	amountCents: cents,
	receivedOn: civilDate,
	method: paymentMethod,
	notes: z.string().nullable(),
	reversedAt: z.iso.datetime().nullable(),
	reversalReason: z.string().nullable(),
});
