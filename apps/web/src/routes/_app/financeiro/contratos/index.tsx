import { Badge } from "@rito/ui/components/badge";
import { buttonVariants } from "@rito/ui/components/button";
import { Combobox } from "@rito/ui/components/combobox";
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
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { PlusIcon } from "lucide-react";
import { z } from "zod";
import { FilterLink, FilterLinks } from "@/components/filter-link.tsx";
import { QueryView } from "@/components/query-view.tsx";
import { useClientNames, useClientOptions } from "@/lib/case-client.ts";
import { formatMoney } from "@/lib/format.ts";
import { describeTerms } from "../-labels.ts";
import { agreementsQuery } from "../-queries.ts";
import { FinanceHeader } from "../-sections.tsx";

const search = z.object({
	situacao: z.enum(["encerrados", "todos"]).optional().catch(undefined),
	cliente: z.uuid().optional().catch(undefined),
	pagina: z.coerce.number().int().min(2).optional().catch(undefined),
});

export const Route = createFileRoute("/_app/financeiro/contratos/")({
	head: () => ({ meta: [{ title: "Contratos de honorários · Rito" }] }),
	validateSearch: search,
	component: Agreements,
});

const FILTERS = [
	{ situacao: undefined, label: "Ativos" },
	{ situacao: "encerrados", label: "Encerrados" },
	{ situacao: "todos", label: "Todos" },
] as const;

const STATUS = { encerrados: "closed", todos: undefined } as const;

function Agreements() {
	const { situacao, cliente, pagina } = Route.useSearch();
	const navigate = Route.useNavigate();
	const agreements = useQuery(
		agreementsQuery({
			page: pagina ?? 1,
			status: situacao ? STATUS[situacao] : "active",
			clientId: cliente,
		}),
	);
	const clients = useClientOptions();
	const names = useClientNames([cliente ?? null]);
	return (
		<>
			<FinanceHeader
				action={
					<Link to="/financeiro/contratos/novo" className={buttonVariants()}>
						<PlusIcon aria-hidden />
						Novo contrato
					</Link>
				}
			/>
			<div className="mb-5 flex flex-wrap items-center justify-between gap-3">
				<FilterLinks label="Situação dos contratos">
					{FILTERS.map((filter) => (
						<FilterLink
							key={filter.label}
							to="/financeiro/contratos"
							search={{ cliente, situacao: filter.situacao }}
							current={filter.situacao === situacao}
						>
							{filter.label}
						</FilterLink>
					))}
				</FilterLinks>
				<div className="w-full sm:w-80">
					<Combobox
						{...clients}
						aria-label="Cliente"
						placeholder="Todos os clientes"
						value={
							cliente
								? { value: cliente, label: names.get(cliente) ?? "" }
								: null
						}
						onValueChange={(value) =>
							void navigate({
								search: { situacao, cliente: value?.value },
								replace: true,
							})
						}
					/>
				</div>
			</div>
			<QueryView query={agreements}>
				{(data) =>
					data.items.length === 0 ? (
						<EmptyState
							title={
								cliente || situacao
									? "Nenhum contrato com esses filtros"
									: "Nenhum contrato ativo"
							}
						/>
					) : (
						<>
							<Table>
								<TableHeader>
									<TableRow>
										<TableHead>Cliente</TableHead>
										<TableHead>Combinado</TableHead>
										<TableHead className="text-right">Recebido</TableHead>
										<TableHead className="text-right">A receber</TableHead>
									</TableRow>
								</TableHeader>
								<TableBody>
									{data.items.map((item) => (
										<TableRow key={item.id}>
											<TableCell className="wrap-anywhere">
												<Link
													to="/financeiro/contratos/$id"
													params={{ id: item.id }}
													className="font-medium underline-offset-4 hover:underline"
												>
													{item.clientName ?? "Cliente sem nome disponível"}
												</Link>
												<span className="text-muted-foreground block">
													{item.description}
												</span>
												{item.status === "closed" && situacao === "todos" && (
													<Badge className="mt-1">Encerrado</Badge>
												)}
											</TableCell>
											<TableCell>{describeTerms(item)}</TableCell>
											<TableCell
												label="Recebido"
												className="tabular-nums md:text-right"
											>
												{formatMoney(item.paidCents)}
											</TableCell>
											<TableCell
												label="A receber"
												className="tabular-nums md:text-right"
											>
												{formatMoney(item.openCents)}
												{item.overdueCents > 0 && (
													<span className="text-destructive block">
														{formatMoney(item.overdueCents)} atrasado
													</span>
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
