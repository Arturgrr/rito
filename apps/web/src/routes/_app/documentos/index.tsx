import { Badge } from "@rito/ui/components/badge";
import { Button } from "@rito/ui/components/button";
import { Combobox } from "@rito/ui/components/combobox";
import {
	Dialog,
	DialogContent,
	DialogTrigger,
} from "@rito/ui/components/dialog";
import { Input } from "@rito/ui/components/input";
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
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
	createFileRoute,
	Link,
	redirect,
	useNavigate,
} from "@tanstack/react-router";
import { PlusIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { z } from "zod";
import { AgentBadge } from "@/components/agent-badge.tsx";
import { QueryView } from "@/components/query-view.tsx";
import { api, unwrap } from "@/lib/api.ts";
import { useCaseOptions, useCaseTitles } from "@/lib/case-client.ts";
import { formatInstant } from "@/lib/format.ts";
import { useDebouncedValue } from "@/lib/use-debounced-value.ts";
import { DetailsForm, type DetailsInput } from "./-details-form.tsx";
import { KIND, STATUS } from "./-labels.ts";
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
	const [text, setText] = useState(busca ?? "");
	const settled = useDebouncedValue(text.trim());
	const documents = useQuery(
		documentsQuery({
			page,
			query: busca,
			status: situacao,
			caseId: caso,
		}),
	);
	const cases = useCaseOptions();
	const items = documents.data?.items ?? [];
	const caseTitles = useCaseTitles([
		caso ?? null,
		...items.map(({ caseId }) => caseId),
	]);

	const filter = (change: Partial<z.output<typeof search>>) =>
		navigate({
			search: (previous) => ({ ...previous, pagina: undefined, ...change }),
			replace: true,
		});
	// biome-ignore lint/correctness/useExhaustiveDependencies: só quando a pessoa para de digitar
	useEffect(() => {
		if (settled !== (busca ?? "")) void filter({ busca: settled || undefined });
	}, [settled]);
	const filtering = Boolean(busca || situacao || caso);

	return (
		<>
			<DocumentsHeader action={<NewDocument />} />
			<div className="mb-5 grid gap-3 md:grid-cols-[1fr_14rem_1fr]">
				<Input
					type="search"
					aria-label="Buscar pelo título"
					placeholder="Buscar pelo título"
					value={text}
					onChange={(event) => setText(event.currentTarget.value)}
				/>
				<Select
					aria-label="Situação"
					options={STATUS_OPTIONS}
					value={situacao ?? "all"}
					onValueChange={(value) =>
						void filter({ situacao: value === "all" ? undefined : value })
					}
				/>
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
			<QueryView query={documents}>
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
										<TableHead>Caso</TableHead>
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
											<TableCell label="Caso">
												{document.caseId
													? caseTitles.get(document.caseId)
													: "Sem caso"}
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

function NewDocument() {
	const [open, setOpen] = useState(false);
	return (
		<Dialog open={open} onOpenChange={setOpen}>
			<DialogTrigger
				render={
					<Button>
						<PlusIcon aria-hidden />
						Novo documento
					</Button>
				}
			/>
			<DialogContent title="Novo documento">
				<NewDocumentForm />
			</DialogContent>
		</Dialog>
	);
}

function NewDocumentForm() {
	const { caso } = Route.useSearch();
	const caseTitles = useCaseTitles([caso ?? null]);
	const navigate = useNavigate();
	const queryClient = useQueryClient();
	const create = useMutation({
		meta: { inlineError: true },
		mutationFn: ({
			details,
			templateId,
		}: {
			details: DetailsInput;
			templateId: string | null;
		}) =>
			unwrap(
				api.POST("/documents/", {
					body: { ...details, ...(templateId ? { templateId } : {}) },
				}),
			),
		async onSuccess({ id }, { templateId }) {
			void queryClient.invalidateQueries({ queryKey: ["documents", "list"] });
			// Do modelo, primeiro se vê o que faltou preencher; em branco, só resta escrever.
			await navigate({
				to: "/documentos/$id",
				params: { id },
				search: templateId ? {} : { modo: "editar" },
			});
		},
	});
	return (
		<DetailsForm
			withTemplate
			initial={{
				title: "",
				kind: null,
				case: caso ? { value: caso, label: caseTitles.get(caso) ?? "" } : null,
				client: null,
				proceedingId: null,
				oabRegistrationId: null,
			}}
			submitLabel="Criar"
			error={create.error}
			onSubmit={(details, templateId) =>
				create.mutateAsync({ details, templateId })
			}
		/>
	);
}
