import { z } from "zod";
import {
	type PaymentRecord,
	paymentMethods,
} from "../../repositories/payment-repository.ts";

export const paymentMethod = z.enum(paymentMethods);

export function toPaymentView(payment: PaymentRecord) {
	return {
		id: payment.id,
		amountCents: payment.amountCents,
		receivedOn: payment.receivedOn,
		method: payment.method,
		notes: payment.notes,
		reversedAt: payment.reversedAt?.toISOString() ?? null,
		reversalReason: payment.reversalReason,
	};
}
