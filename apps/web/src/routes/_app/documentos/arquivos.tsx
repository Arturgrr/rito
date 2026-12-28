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
import { api, unwrap } from "@/lib/api.ts";
import {
	useCaseOptions,
	useCaseTitles,
	useClientNames,
	useClientOptions,
} from "@/lib/case-client.ts";
import { formatInstant } from "@/lib/format.ts";
import { useDocumentAction, useDownload } from "./-mutations.ts";
import { filesQuery } from "./-queries.ts";
import { DocumentsHeader } from "./-sections.tsx";
import { formatBytes } from "./-upload.ts";
import { UploadDialog } from "./-upload-dialog.tsx";

const search = z.object({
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
	const { caso, cliente, pagina } = Route.useSearch();
	const navigate = Route.useNavigate();
	const files = useQuery(
		filesQuery({ page: pagina ?? 1, caseId: caso, clientId: cliente }),
	);
	const items = files.data?.items ?? [];
	const caseTitles = useCaseTitles([
		caso ?? null,
		...items.map(({ caseId }) => caseId),
	]);
	const clientNames = useClientNames([
		cliente ?? null,
		...items.map(({ clientId }) => clientId),
	]);
	const cases = useCaseOptions();
	const clients = useClientOptions();
	const download = useDownload();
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
	const filter = (change: { caso?: string; cliente?: string }) =>
		void navigate({
			search: (previous) => ({ ...previous, pagina: undefined, ...change }),
			replace: true,
		});

	return (
		<>
			<DocumentsHeader
				action={
					<UploadDialog initialCase={chosenCase} initialClient={chosenClient} />
				}
			/>
			<div className="mb-5 grid gap-3 sm:grid-cols-2">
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
			<QueryView query={files}>
				{(data) =>
					data.items.length === 0 ? (
						<EmptyState
							title={
								caso || cliente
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
											<TableCell label="De">
												{[
													file.caseId && caseTitles.get(file.caseId),
													file.clientId && clientNames.get(file.clientId),
												]
													.filter(Boolean)
													.join(" · ")}
											</TableCell>
											<TableCell
												label="Enviado em"
												className="whitespace-nowrap tabular-nums"
											>
												{formatInstant(file.createdAt)}
											</TableCell>
											<TableCell>
												<div className="flex gap-2 max-md:pt-2 md:justify-end">
													<Button
														variant="outline"
														size="sm"
														aria-label={`Baixar ${file.name}`}
														pending={
															download.isPending &&
															download.variables.name === file.name
														}
														onClick={() =>
															download.mutate({
																name: file.name,
																load: () =>
																	unwrap(
																		api.GET("/documents/files/{id}/download", {
																			params: { path: { id: file.id } },
																			parseAs: "blob",
																		}),
																	),
															})
														}
													>
														<DownloadIcon aria-hidden />
														Baixar
													</Button>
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
														onConfirm={() => remove.mutateAsync(file.id)}
													/>
												</div>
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
