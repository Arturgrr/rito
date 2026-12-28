import { Button } from "@rito/ui/components/button";
import { Combobox } from "@rito/ui/components/combobox";
import { ConfirmAction } from "@rito/ui/components/confirm-action";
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
import { createFileRoute } from "@tanstack/react-router";
import { DownloadIcon } from "lucide-react";
import { z } from "zod";
import { QueryView } from "@/components/query-view.tsx";
import { SearchField } from "@/components/search-field.tsx";
import { api, unwrap } from "@/lib/api.ts";
import {
	useCaseOptions,
	useCaseTitles,
	useClientNames,
	useClientOptions,
} from "@/lib/case-client.ts";
import { formatInstant } from "@/lib/format.ts";
import { DownloadButton, loadFile } from "./-download.tsx";
import { linkedTo } from "./-labels.ts";
import { useDocumentAction } from "./-mutations.ts";
import { filesQuery } from "./-queries.ts";
import { DocumentsHeader } from "./-sections.tsx";
import { formatBytes } from "./-upload.ts";
import { UploadDialog } from "./-upload-dialog.tsx";

const search = z.object({
	busca: z.string().trim().min(1).max(100).optional().catch(undefined),
	caso: z.uuid().optional().catch(undefined),
	cliente: z.uuid().optional().catch(undefined),
	pagina: z.coerce.number().int().min(2).optional().catch(undefined),
});

export const Route = createFileRoute("/_app/documentos/arquivos")({
	head: () => ({ meta: [{ title: "Arquivos · Rito" }] }),
	validateSearch: search,
	component: Files,
});

function Files() {
	const { busca, caso, cliente, pagina } = Route.useSearch();
	const navigate = Route.useNavigate();
	const files = useQuery(
		filesQuery({
			page: pagina ?? 1,
			query: busca,
			caseId: caso,
			clientId: cliente,
		}),
	);
	const caseTitles = useCaseTitles([caso ?? null]);
	const clientNames = useClientNames([cliente ?? null]);
	const cases = useCaseOptions();
	const clients = useClientOptions();
	const remove = useDocumentAction(
		(id: string) =>
			unwrap(api.DELETE("/documents/files/{id}", { params: { path: { id } } })),
		"Arquivo excluído.",
	);
	const chosenCase = caso
		? { value: caso, label: caseTitles.get(caso) ?? "" }
		: null;
	const chosenClient = cliente
		? { value: cliente, label: clientNames.get(cliente) ?? "" }
		: null;
	const filter = (change: Partial<z.output<typeof search>>) =>
		void navigate({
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

	return (
		<>
			<DocumentsHeader
				action={
					<UploadDialog initialCase={chosenCase} initialClient={chosenClient} />
				}
			/>
			<div className="mb-5 grid gap-3 md:grid-cols-3">
				<SearchField
					label="Buscar arquivo"
					placeholder="Buscar pelo nome"
					value={busca ?? ""}
					onSearch={(text) => filter({ busca: text || undefined })}
				/>
				<Combobox
					{...cases}
					aria-label="Caso"
					placeholder="Todos os casos"
					value={chosenCase}
					onValueChange={(value) => filter({ caso: value?.value })}
				/>
				<Combobox
					{...clients}
					aria-label="Cliente"
					placeholder="Todos os clientes"
					value={chosenClient}
					onValueChange={(value) => filter({ cliente: value?.value })}
				/>
			</div>
			<QueryView query={files} onPageChange={changePage}>
				{(data) =>
					data.items.length === 0 ? (
						<EmptyState
							title={
								busca || caso || cliente
									? "Nenhum arquivo com esses filtros"
									: "Nenhum arquivo ainda"
							}
						/>
					) : (
						<>
							<Table>
								<TableHeader>
									<TableRow>
										<TableHead>Arquivo</TableHead>
										<TableHead>Caso ou cliente</TableHead>
										<TableHead>Enviado em</TableHead>
										<TableHead>
											<span className="sr-only">Ações</span>
										</TableHead>
									</TableRow>
								</TableHeader>
								<TableBody>
									{data.items.map((file) => (
										<TableRow key={file.id}>
											<TableCell className="wrap-anywhere">
												<span className="font-medium">{file.name}</span>
												<span className="text-muted-foreground block text-sm">
													{formatBytes(file.sizeBytes)}
												</span>
											</TableCell>
											<TableCell label="De">{linkedTo(file)}</TableCell>
											<TableCell
												label="Enviado em"
												className="whitespace-nowrap tabular-nums"
											>
												{formatInstant(file.createdAt)}
											</TableCell>
											<TableCell>
												<div className="flex flex-wrap gap-2 max-md:pt-2 md:justify-end">
													<DownloadButton
														variant="outline"
														size="sm"
														aria-label={`Baixar ${file.name}`}
														name={file.name}
														load={loadFile(file.id)}
													>
														<DownloadIcon aria-hidden />
														Baixar
													</DownloadButton>
													<ConfirmAction
														trigger={
															<Button
																variant="outline"
																size="sm"
																aria-label={`Excluir ${file.name}`}
															>
																Excluir
															</Button>
														}
														title={`Excluir “${file.name}”?`}
														description="O arquivo sai do Rito e não dá para recuperar por aqui."
														confirmLabel="Excluir"
														destructive
														onConfirm={() => remove(file.id)}
													/>
												</div>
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
