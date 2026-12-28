import { Badge } from "@rito/ui/components/badge";
import { Button, buttonVariants } from "@rito/ui/components/button";
import { PageHeader } from "@rito/ui/components/page-header";
import { Pagination } from "@rito/ui/components/pagination";
import { Segmented } from "@rito/ui/components/segmented";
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
import { PlusIcon, UsersIcon } from "lucide-react";
import { z } from "zod";
import { QueryView } from "@/components/query-view.tsx";
import { SearchField } from "@/components/search-field.tsx";
import { ARCHIVE_FILTERS, clientsQuery } from "./-queries.ts";

const search = z.object({
	busca: z.coerce.string().optional().catch(undefined),
	situacao: z
		.enum(["ativos", "arquivados", "todos"])
		.optional()
		.catch(undefined),
	pagina: z.coerce.number().int().min(1).optional().catch(undefined),
});

export const Route = createFileRoute("/_app/clientes/")({
	validateSearch: search,
	head: () => ({ meta: [{ title: "Clientes · Rito" }] }),
	component: Clients,
});

function Clients() {
	const { busca = "", situacao = "ativos", pagina = 1 } = Route.useSearch();
	const navigate = Route.useNavigate();
	const clients = useQuery(
		clientsQuery({ text: busca, archive: situacao, page: pagina }),
	);

	const goToPage = (next: number) =>
		void navigate({ search: (previous) => ({ ...previous, pagina: next }) });

	return (
		<>
			<PageHeader
				title="Clientes"
				actions={
					<Link to="/clientes/novo" className={buttonVariants()}>
						<PlusIcon aria-hidden />
						Novo cliente
					</Link>
				}
			/>
			<div className="mb-4 flex flex-wrap gap-3">
				<SearchField
					label="Buscar cliente"
					placeholder="Nome, CPF ou CNPJ"
					value={busca}
					onSearch={(text) =>
						void navigate({
							replace: true,
							search: (previous) => ({
								...previous,
								busca: text || undefined,
								pagina: undefined,
							}),
						})
					}
				/>
				<Segmented
					aria-label="Quais clientes mostrar"
					className="max-sm:w-full"
					options={ARCHIVE_FILTERS}
					value={situacao}
					onValueChange={(next) =>
						void navigate({
							replace: true,
							search: (previous) => ({
								...previous,
								situacao: next === "ativos" ? undefined : next,
								pagina: undefined,
							}),
						})
					}
				/>
			</div>
			<QueryView query={clients} onPageChange={goToPage}>
				{({ items, page, pageSize, total }) =>
					items.length === 0 ? (
						<NoClients
							text={busca}
							onlyActive={situacao === "ativos"}
							onSearchAll={() =>
								void navigate({
									search: { busca, situacao: "todos" },
								})
							}
						/>
					) : (
						<div className={clients.isPlaceholderData ? "opacity-60" : ""}>
							<Table>
								<TableHeader>
									<TableRow>
										<TableHead>Nome</TableHead>
										<TableHead>CPF ou CNPJ</TableHead>
										<TableHead>Telefone</TableHead>
										<TableHead>E-mail</TableHead>
									</TableRow>
								</TableHeader>
								<TableBody>
									{items.map((client) => (
										<TableRow
											key={client.id}
											className="hover:bg-accent/50 relative"
										>
											<TableCell className="max-md:pb-2">
												<div className="flex flex-wrap items-center gap-x-3 gap-y-1">
													<Link
														to="/clientes/$id"
														params={{ id: client.id }}
														// A linha inteira é clicável, com um link só para leitor de tela.
														className="text-primary focus-visible:after:ring-ring/50 font-medium outline-none after:absolute after:inset-0 after:rounded-xl focus-visible:after:ring-3"
													>
														{client.name}
													</Link>
													{client.archived && <Badge>Arquivado</Badge>}
												</div>
											</TableCell>
											<TableCell
												label="CPF ou CNPJ"
												className="whitespace-nowrap tabular-nums"
											>
												{client.maskedDocument ?? <Missing />}
											</TableCell>
											<TableCell label="Telefone" className="whitespace-nowrap">
												{client.phone ?? <Missing />}
											</TableCell>
											<TableCell
												label="E-mail"
												className="wrap-anywhere max-md:hidden"
											>
												{client.email ?? <Missing />}
											</TableCell>
										</TableRow>
									))}
								</TableBody>
							</Table>
							<Pagination
								page={page}
								pageSize={pageSize}
								total={total}
								onPageChange={goToPage}
							/>
						</div>
					)
				}
			</QueryView>
		</>
	);
}

const Missing = () => (
	<span className="text-muted-foreground">Não informado</span>
);

function NoClients({
	text,
	onlyActive,
	onSearchAll,
}: {
	text: string;
	onlyActive: boolean;
	onSearchAll: () => void;
}) {
	if (text) {
		return (
			<EmptyState
				icon={UsersIcon}
				title={`Nenhum cliente encontrado para “${text}”`}
				action={
					onlyActive && (
						<Button variant="outline" onClick={onSearchAll}>
							Procurar também nos arquivados
						</Button>
					)
				}
			/>
		);
	}
	return (
		<EmptyState
			icon={UsersIcon}
			title={onlyActive ? "Nenhum cliente cadastrado" : "Nenhum cliente aqui"}
			action={
				onlyActive && (
					<Link to="/clientes/novo" className={buttonVariants()}>
						Cadastrar o primeiro
					</Link>
				)
			}
		/>
	);
}
