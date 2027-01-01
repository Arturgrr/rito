import {
	AppError,
	assertHuman,
	type CivilDate,
	type RequestContext,
} from "@rito/module-kit";
import { ExpenseRepository } from "../../repositories/expense-repository.ts";
import { SubmissionRepository } from "../../repositories/submission-repository.ts";
import { assertLinks } from "../client-and-case.ts";
import { assertFinanceAccess } from "../finance-access.ts";
import { type FinanceUseCaseDeps, todayOf } from "../finance-deps.ts";
import { formatCents } from "../money.ts";
import { assertPastOrToday, formatDate } from "../months.ts";
import { type Submission, submitOnce } from "../submit-once.ts";
import { toExpenseView } from "./expense-views.ts";

export interface ExpenseInput extends Submission {
	description: string;
	amountCents: number;
	spentOn: CivilDate;
	clientId: string | null;
	caseId: string | null;
	reimbursable: boolean;
}

export class RegisterExpenseUseCase {
	readonly #deps: FinanceUseCaseDeps;

	constructor(deps: FinanceUseCaseDeps) {
		this.#deps = deps;
	}

	async execute(ctx: RequestContext, data: ExpenseInput) {
		assertHuman(ctx, "expense.register");
		assertFinanceAccess(ctx);
		assertPastOrToday(data.spentOn, todayOf(this.#deps));
		if (data.reimbursable && !data.clientId) {
			throw new AppError(
				"unprocessable",
				"Diga qual cliente vai reembolsar a despesa.",
			);
		}
		await assertLinks(this.#deps, ctx, data);
		const { idempotencyKey: _, ...details } = data;
		const created = await this.#deps.db.run(ctx, async ({ tx, audit }) => {
			const expenses = new ExpenseRepository(tx);
			const id = await submitOnce(
				new SubmissionRepository(tx),
				ctx,
				"expense",
				data,
				async (newId) => {
					await expenses.create({
						...details,
						id: newId,
						tenantId: ctx.tenantId,
					});
					await audit({
						action: "expense.registered",
						entityType: "expense",
						entityId: newId,
						summary: `Despesa de ${formatCents(data.amountCents)} em ${formatDate(data.spentOn)}${data.reimbursable ? ", reembolsável pelo cliente" : ""}.`,
					});
				},
			);
			return expenses.findById(id);
		});
		return toExpenseView(this.#deps, ctx, created);
	}
}
