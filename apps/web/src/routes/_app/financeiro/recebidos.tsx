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
import { createFileRoute, Link } from "@tanstack/react-router";
import { NoteDialog } from "@/components/note-dialog.tsx";
import { QueryView } from "@/components/query-view.tsx";
import { formatCivilDate, formatMoney } from "@/lib/format.ts";
import { EntriesFilter, entriesSearch } from "./-entries-filter.tsx";
import { METHOD } from "./-labels.ts";
import { paymentsQuery, summaryQuery } from "./-queries.ts";
import { useReversePayment } from "./-reverse-payment.ts";
import { FinanceHeader, thisMonth } from "./-sections.tsx";

export const Route = createFileRoute("/_app/financeiro/recebidos")({
	head: () => ({ meta: [{ title: "Recebidos · Rito" }] }),
	validateSearch: entriesSearch,
	component: Payments,
});

function Payments() {
	const { mes: month = thisMonth(), cliente, pagina } = Route.useSearch();
	const navigate = Route.useNavigate();
	const payments = useQuery(
		paymentsQuery({ page: pagina ?? 1, month, clientId: cliente }),
	);
	const summary = useQuery({ ...summaryQuery(month), enabled: !cliente });
	const reverse = useReversePayment();
	return (
		<>
			<FinanceHeader />
			<EntriesFilter
				month={month}
				clientId={cliente}
				onChange={(search) => void navigate({ search })}
			/>
			<QueryView query={payments}>
				{(data) =>
					data.items.length === 0 ? (
						<EmptyState
							title={
								cliente
									? "Nenhum pagamento deste cliente"
									: `Nenhum pagamento em ${formatMonth(`${month}-01`)}`
							}
						/>
					) : (
						<>
							{!cliente && summary.data?.month === month && (
								<p className="mb-3 tabular-nums">
									Total recebido:{" "}
									<strong className="font-semibold">
										{formatMoney(summary.data.receivedCents)}
									</strong>
								</p>
							)}
							<Table>
								<TableHeader>
									<TableRow>
										<TableHead>Cliente</TableHead>
										<TableHead>Recebido em</TableHead>
										<TableHead>Forma</TableHead>
										<TableHead className="text-right">Valor</TableHead>
										<TableHead>
											<span className="sr-only">Ações</span>
										</TableHead>
									</TableRow>
								</TableHeader>
								<TableBody>
									{data.items.map((payment) => (
										<TableRow key={payment.id}>
											<TableCell className="wrap-anywhere">
												<Link
													to="/financeiro/contratos/$id"
													params={{ id: payment.agreementId }}
													className="font-medium underline-offset-4 hover:underline"
												>
													{payment.clientName ?? "Cliente sem nome disponível"}
												</Link>
												<span className="text-muted-foreground block">
													{payment.description}
												</span>
												{payment.notes && (
													<span className="text-muted-foreground block text-sm">
														{payment.notes}
													</span>
												)}
											</TableCell>
											<TableCell label="Recebido em" className="tabular-nums">
												{formatCivilDate(payment.receivedOn)}
											</TableCell>
											<TableCell label="Forma">
												{METHOD[payment.method]}
											</TableCell>
											<TableCell
												label="Valor"
												className="tabular-nums md:text-right"
											>
												<span
													className={
														payment.reversedAt ? "line-through" : "font-medium"
													}
												>
													{formatMoney(payment.amountCents)}
												</span>
											</TableCell>
											<TableCell className="md:text-right">
												{payment.reversedAt ? (
													<span className="wrap-anywhere">
														Estornado: {payment.reversalReason}
													</span>
												) : (
													<NoteDialog
														trigger={
															<Button
																variant="outline"
																size="sm"
																aria-label={`Estornar pagamento de ${formatMoney(payment.amountCents)}`}
															>
																Estornar
															</Button>
														}
														{...reverse(
															payment.id,
															formatMoney(payment.amountCents),
														)}
													/>
												)}
											</TableCell>
										</TableRow>
									))}
								</TableBody>
							</Table>
							<Pagination
								{...data}
								onPageChange={(next) =>
									void navigate({
										search: (previous) => ({
											...previous,
											pagina: next > 1 ? next : undefined,
										}),
									})
								}
							/>
						</>
					)
				}
			</QueryView>
		</>
	);
}
