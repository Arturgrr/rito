import { Card } from "@rito/ui/components/card";
import { EmptyState } from "@rito/ui/components/states";
import { formatMonth } from "@rito/ui/lib/civil-date";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { z } from "zod";
import { QueryView } from "@/components/query-view.tsx";
import { formatCivilDate, formatMoney, todayInOffice } from "@/lib/format.ts";
import { describeDue } from "@/lib/relative-date.ts";
import { Figure, Figures } from "./-figures.tsx";
import { PaymentDialog } from "./-payment-dialog.tsx";
import {
	type Installment,
	receivablesQuery,
	summaryQuery,
} from "./-queries.ts";
import {
	FinanceHeader,
	MonthNavigator,
	monthParam,
	thisMonth,
} from "./-sections.tsx";

export const Route = createFileRoute("/_app/financeiro/")({
	validateSearch: z.object({ mes: monthParam }),
	component: Receivables,
});

function Receivables() {
	const { mes: month = thisMonth() } = Route.useSearch();
	const navigate = Route.useNavigate();
	const receivables = useQuery(receivablesQuery(month));
	return (
		<>
			<FinanceHeader />
			<MonthNavigator
				month={month}
				onMonthChange={(mes) => void navigate({ search: { mes } })}
			/>
			<MonthSummary month={month} />
			<QueryView query={receivables}>
				{(items) => {
					const overdue = items.filter(({ status }) => status === "overdue");
					const upcoming = items.filter(({ status }) => status !== "overdue");
					const today = todayInOffice();
					return items.length === 0 ? (
						<EmptyState
							title={`Nada a receber até o fim de ${formatMonth(`${month}-01`)}`}
						/>
					) : (
						<div className="space-y-6">
							<Group title="Atrasadas" items={overdue} />
							<Group
								title="Vence hoje"
								items={upcoming.filter(({ dueOn }) => dueOn === today)}
							/>
							<Group
								title="A vencer"
								items={upcoming.filter(({ dueOn }) => dueOn !== today)}
							/>
						</div>
					);
				}}
			</QueryView>
		</>
	);
}

function MonthSummary({ month }: { month: string }) {
	const summary = useQuery(summaryQuery(month));
	return (
		<Card className="my-6">
			<QueryView query={summary}>
				{(data) => (
					<Figures>
						<Figure label="Recebido" cents={data.receivedCents} />
						<Figure label="Previsto" cents={data.expectedCents} />
						<Figure
							label="Atrasado"
							cents={data.overdueCents}
							danger={data.overdueCents > 0}
						/>
						<Figure
							label="Despesas"
							cents={data.expensesCents}
							hint={
								data.reimbursableExpensesCents > 0
									? `${formatMoney(data.reimbursableExpensesCents)} a reembolsar`
									: undefined
							}
						/>
					</Figures>
				)}
			</QueryView>
		</Card>
	);
}

function Group({ title, items }: { title: string; items: Installment[] }) {
	const today = todayInOffice();
	if (items.length === 0) return null;
	const total = items.reduce((sum, { openCents }) => sum + openCents, 0);
	return (
		<Card>
			<div className="flex flex-wrap items-baseline justify-between gap-x-4">
				<h2 className="text-xl font-semibold">{title}</h2>
				<p className="tabular-nums">{formatMoney(total)}</p>
			</div>
			<ul className="-my-3.5 divide-y">
				{items.map((item) => (
					<li
						key={item.id}
						className="flex flex-wrap items-center gap-x-6 gap-y-3 py-3.5"
					>
						<div className="min-w-0 flex-1 basis-64">
							<Link
								to="/financeiro/contratos/$id"
								params={{ id: item.agreementId }}
								className="font-medium underline-offset-4 hover:underline"
							>
								{item.clientName ?? "Cliente sem nome disponível"}
							</Link>
							<p className="text-muted-foreground wrap-anywhere">
								{item.description}
							</p>
						</div>
						<div className="basis-44">
							<p className="tabular-nums">{formatCivilDate(item.dueOn)}</p>
							<p
								className={
									item.status === "overdue"
										? "text-destructive"
										: "text-muted-foreground"
								}
							>
								{describeDue(item.dueOn, today)}
							</p>
						</div>
						<div className="basis-36 tabular-nums sm:text-right">
							<p className="text-lg font-semibold">
								{formatMoney(item.openCents)}
							</p>
							{item.paidCents > 0 && (
								<p className="text-muted-foreground text-sm">
									falta de {formatMoney(item.amountCents)}
								</p>
							)}
						</div>
						<PaymentDialog installment={item} clientName={item.clientName} />
					</li>
				))}
			</ul>
		</Card>
	);
}
