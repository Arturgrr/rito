import { Badge } from "@rito/ui/components/badge";
import { Button } from "@rito/ui/components/button";
import { Pagination } from "@rito/ui/components/pagination";
import { EmptyState } from "@rito/ui/components/states";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@rito/ui/components/table";
import { formatMonth } from "@rito/ui/lib/civil-date";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { NoteDialog } from "@/components/note-dialog.tsx";
import { QueryView } from "@/components/query-view.tsx";
import { api, unwrap } from "@/lib/api.ts";
import { formatCivilDate, formatMoney } from "@/lib/format.ts";
import { useDecision } from "@/lib/use-decision.ts";
import { EntriesFilter, entriesSearch } from "./-entries-filter.tsx";
import { NewExpense } from "./-new-expense.tsx";
import { expensesQuery, financeKey, summaryQuery } from "./-queries.ts";
import { FinanceHeader, thisMonth } from "./-sections.tsx";

export const Route = createFileRoute("/_app/financeiro/despesas")({
	head: () => ({ meta: [{ title: "Despesas · Rito" }] }),
	validateSearch: entriesSearch,
	component: Expenses,
});

function Expenses() {
	const { mes: month = thisMonth(), cliente, pagina } = Route.useSearch();
	const navigate = Route.useNavigate();
	const expenses = useQuery(
		expensesQuery({ page: pagina ?? 1, month, clientId: cliente }),
	);
	const summary = useQuery({ ...summaryQuery(month), enabled: !cliente });
	const decide = useDecision(financeKey);
	const changePage = (next: number) =>
		void navigate({
			search: (previous) => ({
				...previous,
				pagina: next > 1 ? next : undefined,
			}),
		});
	return (
		<>
			<FinanceHeader action={<NewExpense />} />
			<EntriesFilter
				month={month}
				clientId={cliente}
				onChange={(search) => void navigate({ search })}
			/>
			<QueryView query={expenses} onPageChange={changePage}>
				{(data) =>
					data.items.length === 0 ? (
						<EmptyState
							title={
								cliente
									? "Nenhuma despesa deste cliente"
									: `Nenhuma despesa em ${formatMonth(`${month}-01`)}`
							}
						/>
					) : (
						<>
							{!cliente && summary.data?.month === month && (
								<p className="mb-3 tabular-nums">
									Total:{" "}
									<strong className="font-semibold">
										{formatMoney(summary.data.expensesCents)}
									</strong>
									{summary.data.reimbursableExpensesCents > 0 &&
										`, dos quais ${formatMoney(summary.data.reimbursableExpensesCents)} a reembolsar`}
								</p>
							)}
							<Table>
								<TableHeader>
									<TableRow>
										<TableHead>Despesa</TableHead>
										<TableHead>Dia</TableHead>
										<TableHead className="text-right">Valor</TableHead>
										<TableHead>
											<span className="sr-only">Ações</span>
										</TableHead>
									</TableRow>
								</TableHeader>
								<TableBody>
									{data.items.map((expense) => (
										<TableRow key={expense.id}>
											<TableCell className="wrap-anywhere">
												<span className="flex flex-wrap items-center gap-x-3 gap-y-1 font-medium">
													{expense.description}
													{expense.reimbursable && !expense.cancelledAt && (
														<Badge tone="info">Cliente reembolsa</Badge>
													)}
												</span>
												<span className="text-muted-foreground block">
													{[expense.clientName, expense.caseTitle]
														.filter(Boolean)
														.join(" · ")}
												</span>
											</TableCell>
											<TableCell label="Dia" className="tabular-nums">
												{formatCivilDate(expense.spentOn)}
											</TableCell>
											<TableCell
												label="Valor"
												className="tabular-nums md:text-right"
											>
												<span
													className={
														expense.cancelledAt ? "line-through" : "font-medium"
													}
												>
													{formatMoney(expense.amountCents)}
												</span>
											</TableCell>
											<TableCell className="md:text-right">
												{expense.cancelledAt ? (
													<span className="wrap-anywhere">
														Anulada: {expense.cancelReason}
													</span>
												) : (
													<NoteDialog
														trigger={
															<Button
																variant="outline"
																size="sm"
																aria-label={`Anular despesa ${expense.description}`}
															>
																Anular
															</Button>
														}
														title={`Anular a despesa “${expense.description}”?`}
														description="Ela deixa de contar nos totais, mas continua na lista com o motivo."
														noteLabel="Motivo"
														requiredMessage="Escreva o motivo."
														minLength={3}
														maxLength={500}
														confirmLabel="Anular despesa"
														destructive
														onConfirm={(reason) =>
															decide(
																() =>
																	unwrap(
																		api.POST("/finance/expenses/{id}/cancel", {
																			params: { path: { id: expense.id } },
																			body: { reason: reason ?? "" },
																		}),
																	),
																"Despesa anulada.",
															)
														}
													/>
												)}
											</TableCell>
										</TableRow>
									))}
								</TableBody>
							</Table>
							<Pagination {...data} onPageChange={changePage} />
						</>
					)
				}
			</QueryView>
		</>
	);
}
