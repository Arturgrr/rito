import {
	AppError,
	assertHuman,
	type CivilDate,
	notFound,
	type RequestContext,
} from "@rito/module-kit";
import { InstallmentRepository } from "../../repositories/installment-repository.ts";
import {
	type PaymentRecord,
	PaymentRepository,
} from "../../repositories/payment-repository.ts";
import { SubmissionRepository } from "../../repositories/submission-repository.ts";
import { assertFinanceAccess } from "../finance-access.ts";
import { type FinanceUseCaseDeps, todayOf } from "../finance-deps.ts";
import {
	assertOpen,
	loadInstallment,
	lockInstallment,
} from "../installments/installment-rules.ts";
import { formatCents } from "../money.ts";
import { assertPastOrToday, formatDate } from "../months.ts";
import { type Submission, submitOnce } from "../submit-once.ts";
import { savePaidAmount } from "./paid-amount.ts";
import { toPaymentView } from "./payment-views.ts";

export interface PaymentInput extends Submission {
	amountCents: number;
	receivedOn: CivilDate;
	method: PaymentRecord["method"];
	notes: string | null;
}

/** Reenvio com a mesma chave devolve o pagamento original, mesmo que ele já tenha sido estornado. */
export class RegisterPaymentUseCase {
	readonly #deps: FinanceUseCaseDeps;

	constructor(deps: FinanceUseCaseDeps) {
		this.#deps = deps;
	}

	async execute(
		ctx: RequestContext,
		installmentId: string,
		data: PaymentInput,
	) {
		assertHuman(ctx, "payment.register");
		assertFinanceAccess(ctx);
		const { userId } = ctx.actor;
		assertPastOrToday(data.receivedOn, todayOf(this.#deps));
		const { idempotencyKey: _, ...details } = data;
		const payment = await this.#deps.db.run(ctx, async ({ tx, audit }) => {
			const installments = new InstallmentRepository(tx);
			const payments = new PaymentRepository(tx);
			const paymentId = await submitOnce(
				new SubmissionRepository(tx),
				ctx,
				`payment:${installmentId}`,
				data,
				async (newId) => {
					const before = await lockInstallment(installments, installmentId);
					assertOpen(before);
					const open = before.amountCents - before.paidCents;
					if (data.amountCents > open) {
						throw new AppError(
							"unprocessable",
							`O valor passa do que falta nesta parcela (${formatCents(open)}).`,
							{ openCents: open },
						);
					}
					await payments.create({
						...details,
						id: newId,
						tenantId: ctx.tenantId,
						installmentId,
						createdByUserId: userId,
					});
					await savePaidAmount(
						{ installments, payments },
						before,
						before.paidCents + data.amountCents,
					);
					await audit({
						action: "payment.registered",
						entityType: "payment",
						entityId: newId,
						summary: `Pagamento de ${formatCents(data.amountCents)} recebido em ${formatDate(data.receivedOn)}.`,
					});
				},
			);
			const row = await payments.findById(paymentId);
			if (!row) throw notFound("Pagamento");
			return row;
		});
		return {
			payment: toPaymentView(payment),
			installment: await loadInstallment(this.#deps, ctx, installmentId),
		};
	}
}
