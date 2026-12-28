import {
	AppError,
	assertHuman,
	assertNotAgent,
	type CivilDate,
	notFound,
	type RequestContext,
} from "@rito/module-kit";
import { and, count, desc, eq, gte, isNull, lte } from "drizzle-orm";
import { expenses } from "../database/schema/index.ts";
import { formatCents } from "./money.ts";
import { assertPastOrToday, formatDate } from "./months.ts";
import { assertFinanceAccess, type Shared } from "./shared.ts";
import { type Submission, submitOnce } from "./submissions.ts";

type Expense = typeof expenses.$inferSelect;

export interface NewExpense extends Submission {
	description: string;
	amountCents: number;
	spentOn: CivilDate;
	clientId: string | null;
	caseId: string | null;
	reimbursable: boolean;
}

export function createExpenses(shared: Shared) {
	const { db } = shared;

	async function present(ctx: RequestContext, rows: Expense[]) {
		return (await shared.withNames(ctx, rows)).map((row) => ({
			id: row.id,
			description: row.description,
			amountCents: row.amountCents,
			spentOn: row.spentOn,
			clientId: row.clientId,
			clientName: row.clientName,
			caseId: row.caseId,
			caseTitle: row.caseTitle,
			reimbursable: row.reimbursable,
			cancelledAt: row.cancelledAt?.toISOString() ?? null,
			cancelReason: row.cancelReason,
		}));
	}

	async function presentOne(ctx: RequestContext, row: Expense | undefined) {
		const [view] = row ? await present(ctx, [row]) : [];
		if (!view) throw notFound("Despesa");
		return view;
	}

	return {
		async list(
			ctx: RequestContext,
			filter: {
				from?: CivilDate;
				to?: CivilDate;
				clientId?: string;
				caseId?: string;
				reimbursable?: boolean;
				page: number;
				pageSize: number;
			},
		) {
			assertNotAgent(ctx, "expense.list");
			assertFinanceAccess(ctx);
			const { page, pageSize } = filter;
			const where = and(
				filter.from ? gte(expenses.spentOn, filter.from) : undefined,
				filter.to ? lte(expenses.spentOn, filter.to) : undefined,
				filter.clientId ? eq(expenses.clientId, filter.clientId) : undefined,
				filter.caseId ? eq(expenses.caseId, filter.caseId) : undefined,
				filter.reimbursable === undefined
					? undefined
					: eq(expenses.reimbursable, filter.reimbursable),
			);
			const { rows, total } = await db.run(ctx, async ({ tx }) => {
				const [counted] = await tx
					.select({ total: count() })
					.from(expenses)
					.where(where);
				const rows = await tx
					.select()
					.from(expenses)
					.where(where)
					.orderBy(desc(expenses.spentOn), desc(expenses.id))
					.limit(pageSize)
					.offset((page - 1) * pageSize);
				return { rows, total: counted?.total ?? 0 };
			});
			return { items: await present(ctx, rows), total, page, pageSize };
		},

		async register(ctx: RequestContext, data: NewExpense) {
			assertHuman(ctx, "expense.register");
			assertFinanceAccess(ctx);
			assertPastOrToday(data.spentOn, shared.today());
			if (data.reimbursable && !data.clientId) {
				throw new AppError(
					"unprocessable",
					"Diga qual cliente vai reembolsar a despesa.",
				);
			}
			await shared.checkLinks(ctx, data);
			const { idempotencyKey: _, ...details } = data;
			const created = await db.run(ctx, async (uow) => {
				const { tx, audit } = uow;
				const id = await submitOnce(
					uow,
					ctx,
					"expense",
					data,
					async (newId) => {
						await tx
							.insert(expenses)
							.values({ ...details, id: newId, tenantId: ctx.tenantId });
						await audit({
							action: "expense.registered",
							entityType: "expense",
							entityId: newId,
							summary: `Despesa de ${formatCents(data.amountCents)} em ${formatDate(data.spentOn)}${data.reimbursable ? ", reembolsável pelo cliente" : ""}.`,
						});
					},
				);
				const [row] = await tx
					.select()
					.from(expenses)
					.where(eq(expenses.id, id));
				return row;
			});
			return presentOne(ctx, created);
		},

		/** Despesa errada é cancelada e lançada de novo; nada some do histórico. */
		async cancel(ctx: RequestContext, id: string, reason: string) {
			assertHuman(ctx, "expense.cancel");
			assertFinanceAccess(ctx);
			const cancelled = await db.run(ctx, async ({ tx, audit }) => {
				const [row] = await tx
					.update(expenses)
					.set({ cancelledAt: shared.now(), cancelReason: reason })
					.where(and(eq(expenses.id, id), isNull(expenses.cancelledAt)))
					.returning();
				if (!row) {
					const [existing] = await tx
						.select({ id: expenses.id })
						.from(expenses)
						.where(eq(expenses.id, id));
					if (!existing) throw notFound("Despesa");
					throw new AppError("conflict", "Esta despesa já foi cancelada.");
				}
				await audit({
					action: "expense.cancelled",
					entityType: "expense",
					entityId: id,
					summary: `Despesa de ${formatCents(row.amountCents)}, de ${formatDate(row.spentOn)}, cancelada.`,
				});
				return row;
			});
			return presentOne(ctx, cancelled);
		},
	};
}
