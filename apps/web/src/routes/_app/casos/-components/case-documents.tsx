import { Badge } from "@rito/ui/components/badge";
import { buttonVariants } from "@rito/ui/components/button";
import { Card, CardHeader, CardTitle } from "@rito/ui/components/card";
import { cn } from "@rito/ui/lib/utils";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { QueryView } from "@/components/query-view.tsx";
import { formatInstant } from "@/lib/format.ts";
import { DownloadButton, loadFile } from "../../documentos/-download.tsx";
import { KIND, STATUS } from "../../documentos/-labels.ts";
import { NewDocument } from "../../documentos/-new-document.tsx";
import { caseDocumentsQuery, caseFilesQuery } from "../-queries.ts";

export function CaseDocuments({
	caseId,
	caseTitle,
}: {
	caseId: string;
	caseTitle: string;
}) {
	const documents = useQuery(caseDocumentsQuery(caseId));
	const files = useQuery(caseFilesQuery(caseId));
	return (
		<div className="space-y-6">
			<Card>
				<CardHeader>
					<CardTitle>Peças e documentos</CardTitle>
					<div className="flex flex-wrap gap-3">
						<Link
							to="/documentos"
							search={{ caso: caseId }}
							className={cn(buttonVariants({ variant: "outline" }))}
						>
							Ir para Documentos
						</Link>
						<NewDocument about={{ value: caseId, label: caseTitle }} />
					</div>
				</CardHeader>
				<QueryView query={documents}>
					{(items) =>
						items.length === 0 ? (
							<p className="text-muted-foreground">
								Nenhum documento escrito para este caso.
							</p>
						) : (
							<ul className="divide-y">
								{items.map((document) => (
									<li
										key={document.id}
										className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3 first:pt-0 last:pb-0"
									>
										<div className="min-w-0">
											<Link
												to="/documentos/$id"
												params={{ id: document.id }}
												className="text-primary font-medium wrap-anywhere underline underline-offset-4 hover:no-underline"
											>
												{document.title}
											</Link>
											<p className="text-muted-foreground">
												{KIND[document.kind]}, alterado em{" "}
												{formatInstant(document.updatedAt)}
											</p>
										</div>
										<Badge tone={STATUS[document.status].tone}>
											{STATUS[document.status].label}
										</Badge>
									</li>
								))}
							</ul>
						)
					}
				</QueryView>
			</Card>
			<Card>
				<CardHeader>
					<CardTitle>Arquivos anexados</CardTitle>
				</CardHeader>
				<QueryView query={files}>
					{(items) =>
						items.length === 0 ? (
							<p className="text-muted-foreground">
								Nenhum arquivo anexado a este caso.
							</p>
						) : (
							<ul className="divide-y">
								{items.map((file) => (
									<li key={file.id} className="py-3 first:pt-0 last:pb-0">
										<DownloadButton
											variant="link"
											size="inline"
											className="justify-start text-left font-medium wrap-anywhere whitespace-normal"
											name={file.name}
											load={loadFile(file.id)}
										>
											{file.name}
										</DownloadButton>
										<p className="text-muted-foreground">
											Enviado em {formatInstant(file.createdAt)}
										</p>
									</li>
								))}
							</ul>
						)
					}
				</QueryView>
			</Card>
		</div>
	);
}
