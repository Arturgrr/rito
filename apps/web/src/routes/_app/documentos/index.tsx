import { Badge } from "@rito/ui/components/badge";
import { Combobox } from "@rito/ui/components/combobox";
import { Pagination } from "@rito/ui/components/pagination";
import { Select } from "@rito/ui/components/select";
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
import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { z } from "zod";
import { AgentBadge } from "@/components/agent-badge.tsx";
import { QueryView } from "@/components/query-view.tsx";
import { SearchField } from "@/components/search-field.tsx";
import { useCaseOptions, useCaseTitles } from "@/lib/case-client.ts";
import { formatInstant } from "@/lib/format.ts";
import { KIND, linkedTo, STATUS } from "./-labels.ts";
import { NewDocument } from "./-new-document.tsx";
import { documentsQuery } from "./-queries.ts";
import { DocumentsHeader } from "./-sections.tsx";

const search = z.object({
	/** É assim que os avisos chegam aqui; o endereço de um documento é `/documentos/$id`. */
	id: z.uuid().optional().catch(undefined),
	busca: z.string().trim().min(1).max(100).optional().catch(undefined),
	situacao: z.enum(["draft", "approved", "filed"]).optional().catch(undefined),
	caso: z.uuid().optional().catch(undefined),
	pagina: z.coerce.number().int().min(2).optional().catch(undefined),
});

export const Route = createFileRoute("/_app/documentos/")({
	head: () => ({ meta: [{ title: "Documentos · Rito" }] }),
	validateSearch: search,
	beforeLoad({ search: { id } }) {
		if (id) {
			throw redirect({ to: "/documentos/$id", params: { id }, replace: true });
		}
	},
	component: Documents,
});

const STATUS_OPTIONS = [
	{ value: "all", label: "Todas as situações" },
	{ value: "draft", label: "Rascunhos" },
	{ value: "approved", label: "Aprovados" },
	{ value: "filed", label: "Protocolados" },
] as const;

function Documents() {
	const { busca, situacao, caso, pagina } = Route.useSearch();
	const navigate = Route.useNavigate();
	const page = pagina ?? 1;
	const documents = useQuery(
		documentsQuery({
			page,
			query: busca,
			status: situacao,
			caseId: caso,
		}),
	);
	const cases = useCaseOptions();
	const caseTitles = useCaseTitles([caso ?? null]);

	const filter = (change: Partial<z.output<typeof search>>) =>
		navigate({
			search: (previous) => ({ ...previous, pagina: undefined, ...change }),
			replace: true,
		});
	const changePage = (next: number) =>
		void navigate({
			search: (previous) => ({
				...previous,
				pagina: next > 1 ? next : undefined,
			}),
		});
	const filtering = Boolean(busca || situacao || caso);

	return (
		<>
			<DocumentsHeader
				action={
					<NewDocument
						about={
							caso
								? { value: caso, label: caseTitles.get(caso) ?? "" }
								: undefined
						}
					/>
				}
			/>
			<div className="mb-5 flex flex-wrap gap-3">
				<SearchField
					label="Buscar documento"
					placeholder="Buscar pelo título"
					value={busca ?? ""}
					onSearch={(text) => void filter({ busca: text || undefined })}
				/>
				<Select
					aria-label="Situação"
					className="sm:w-56"
					options={STATUS_OPTIONS}
					value={situacao ?? "all"}
					onValueChange={(value) =>
						void filter({ situacao: value === "all" ? undefined : value })
					}
				/>
				<div className="w-full sm:w-72">
					<Combobox
						{...cases}
						aria-label="Caso"
						placeholder="Todos os casos"
						value={
							caso ? { value: caso, label: caseTitles.get(caso) ?? "" } : null
						}
						onValueChange={(value) => void filter({ caso: value?.value })}
					/>
				</div>
			</div>
			<QueryView query={documents} onPageChange={changePage}>
				{(data) =>
					data.items.length === 0 ? (
						<EmptyState
							title={
								filtering
									? "Nenhum documento com esses filtros"
									: "Nenhum documento ainda"
							}
						/>
					) : (
						<>
							<Table>
								<TableHeader>
									<TableRow>
										<TableHead>Documento</TableHead>
										<TableHead>Caso ou cliente</TableHead>
										<TableHead>Situação</TableHead>
										<TableHead>Última mudança</TableHead>
									</TableRow>
								</TableHeader>
								<TableBody>
									{data.items.map((document) => (
										<TableRow key={document.id}>
											<TableCell>
												<Link
													to="/documentos/$id"
													params={{ id: document.id }}
													className="font-medium underline-offset-4 hover:underline"
												>
													{document.title}
												</Link>
												<p className="text-muted-foreground text-sm">
													{KIND[document.kind]}
												</p>
											</TableCell>
											<TableCell label="De">
												{linkedTo(document) ?? "Sem caso nem cliente"}
											</TableCell>
											<TableCell>
												<div className="flex flex-wrap gap-2">
													<Badge tone={STATUS[document.status].tone}>
														{STATUS[document.status].label}
													</Badge>
													{document.status === "draft" &&
														document.latestVersion.authorKind === "agent" && (
															<AgentBadge />
														)}
												</div>
											</TableCell>
											<TableCell
												label="Última mudança"
												className="whitespace-nowrap tabular-nums"
											>
												{formatInstant(document.updatedAt)}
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
