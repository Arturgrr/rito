import { Button, buttonVariants } from "@rito/ui/components/button";
import { ConfirmAction } from "@rito/ui/components/confirm-action";
import { EmptyState } from "@rito/ui/components/states";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { PlusIcon } from "lucide-react";
import { QueryView } from "@/components/query-view.tsx";
import { api, unwrap } from "@/lib/api.ts";
import { KIND } from "../-labels.ts";
import { useDocumentAction } from "../-mutations.ts";
import { templatesQuery } from "../-queries.ts";
import { DocumentsHeader } from "../-sections.tsx";

export const Route = createFileRoute("/_app/documentos/modelos/")({
	head: () => ({ meta: [{ title: "Modelos · Rito" }] }),
	component: Templates,
});

function Templates() {
	const templates = useQuery(templatesQuery);
	const archive = useDocumentAction(
		(id: string) =>
			unwrap(
				api.DELETE("/documents/templates/{id}", { params: { path: { id } } }),
			),
		"Modelo arquivado.",
	);
	return (
		<>
			<DocumentsHeader
				action={
					<Link to="/documentos/modelos/novo" className={buttonVariants()}>
						<PlusIcon aria-hidden />
						Novo modelo
					</Link>
				}
			/>
			<QueryView query={templates}>
				{(items) =>
					items.length === 0 ? (
						<EmptyState
							title="Nenhum modelo ainda"
							description="Um modelo tem campos, como o nome do cliente, que o Rito preenche em cada documento novo."
						/>
					) : (
						<ul className="bg-card divide-y rounded-xl border">
							{items.map(({ id, name, kind }) => (
								<li
									key={id}
									className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
								>
									<div className="min-w-0">
										<Link
											to="/documentos/modelos/$id"
											params={{ id }}
											className="font-medium underline-offset-4 hover:underline"
										>
											{name}
										</Link>
										<p className="text-muted-foreground text-sm">
											{KIND[kind]}
										</p>
									</div>
									<ConfirmAction
										trigger={
											<Button
												variant="outline"
												size="sm"
												aria-label={`Arquivar ${name}`}
											>
												Arquivar
											</Button>
										}
										title={`Arquivar o modelo “${name}”?`}
										description="Ele sai da lista e não dá para usar de novo. Os documentos já criados com ele continuam iguais."
										confirmLabel="Arquivar"
										destructive
										onConfirm={() => archive.mutateAsync(id)}
									/>
								</li>
							))}
						</ul>
					)
				}
			</QueryView>
		</>
	);
}
