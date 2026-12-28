import { buttonVariants } from "@rito/ui/components/button";
import { PageHeader } from "@rito/ui/components/page-header";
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
import { cn } from "@rito/ui/lib/utils";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { BriefcaseIcon, LockIcon, PlusIcon } from "lucide-react";
import { z } from "zod";
import { QueryView } from "@/components/query-view.tsx";
import { SearchField } from "@/components/search-field.tsx";
import { formatCnj } from "@/lib/format.ts";
import { CaseStatusBadge } from "./-components/case-badges.tsx";
import { clientNames } from "./-components/client-names.ts";
import { AREA, AREA_OPTIONS, STATUS } from "./-labels.ts";
import { casesQuery } from "./-queries.ts";

const status = z.enum(["prospect", "active", "suspended", "closed"]);
const area = z.enum([
	"civil",
	"family",
	"succession",
	"consumer",
	"labor",
	"social_security",
	"criminal",
	"tax",
	"business",
	"administrative",
	"real_estate",
	"other",
]);

const search = z.object({
	busca: z.coerce.string().optional().catch(undefined),
	situacao: status.optional().catch(undefined),
	area: area.optional().catch(undefined),
	pagina: z.coerce.number().int().min(1).optional().catch(undefined),
});

export const Route = createFileRoute("/_app/casos/")({
	validateSearch: search,
	head: () => ({ meta: [{ title: "Casos · Rito" }] }),
	component: Cases,
});

const ALL = "all";
const STATUS_FILTER = [
	{ value: ALL, label: "Toda situação" },
	...status.options.map((value) => ({ value, label: STATUS[value].label })),
];
const AREA_FILTER = [{ value: ALL, label: "Toda área" }, ...AREA_OPTIONS];

function Cases() {
	const filter = Route.useSearch();
	const navigate = Route.useNavigate();
	const cases = useQuery(
		casesQuery({
			text: filter.busca ?? "",
			status: filter.situacao,
			area: filter.area,
			page: filter.pagina ?? 1,
		}),
	);
	const change = (next: Partial<typeof filter>) =>
		void navigate({
			replace: true,
			search: (previous) => ({ ...previous, ...next, pagina: undefined }),
		});
	const goToPage = (next: number) =>
		void navigate({ search: (previous) => ({ ...previous, pagina: next }) });
	const filtered = Boolean(filter.busca || filter.situacao || filter.area);

	return (
		<>
			<PageHeader
				title="Casos"
				actions={
					<Link to="/casos/novo" className={buttonVariants()}>
						<PlusIcon aria-hidden />
						Novo caso
					</Link>
				}
			/>
			<div className="mb-4 flex flex-wrap gap-3">
				<SearchField
					label="Buscar caso"
					placeholder="Título, parte, cliente ou número do processo"
					value={filter.busca ?? ""}
					onSearch={(text) => change({ busca: text || undefined })}
				/>
				<div className="grid w-full grid-cols-2 gap-3 sm:flex sm:w-auto">
					<Select
						aria-label="Situação"
						className="sm:w-52"
						options={STATUS_FILTER}
						value={filter.situacao ?? ALL}
						onValueChange={(value) =>
							change({ situacao: status.safeParse(value).data })
						}
					/>
					<Select
						aria-label="Área"
						className="sm:w-48"
						options={AREA_FILTER}
						value={filter.area ?? ALL}
						onValueChange={(value) =>
							change({ area: area.safeParse(value).data })
						}
					/>
				</div>
			</div>
			<QueryView query={cases} onPageChange={goToPage}>
				{({ items, page, pageSize, total }) =>
					items.length === 0 ? (
						<EmptyState
							icon={BriefcaseIcon}
							title={
								filtered ? "Nenhum caso encontrado" : "Nenhum caso cadastrado"
							}
							action={
								filtered ? (
									<Link
										to="/casos"
										search={{}}
										className={cn(buttonVariants({ variant: "outline" }))}
									>
										Mostrar todos os casos
									</Link>
								) : (
									<Link to="/casos/novo" className={buttonVariants()}>
										Abrir o primeiro caso
									</Link>
								)
							}
						/>
					) : (
						<div className={cases.isPlaceholderData ? "opacity-60" : ""}>
							<Table>
								<TableHeader>
									<TableRow>
										<TableHead>Caso</TableHead>
										<TableHead>Cliente</TableHead>
										<TableHead>Processo</TableHead>
										<TableHead>Situação</TableHead>
									</TableRow>
								</TableHeader>
								<TableBody>
									{items.map((item) => (
										<TableRow
											key={item.id}
											className="hover:bg-accent/50 relative"
										>
											<TableCell className="max-md:pb-2">
												<Link
													to="/casos/$id"
													params={{ id: item.id }}
													className="text-primary focus-visible:after:ring-ring/50 font-medium outline-none after:absolute after:inset-0 after:rounded-xl focus-visible:after:ring-3"
												>
													{item.title}
												</Link>
												<p className="text-muted-foreground text-sm">
													{AREA[item.area]}
												</p>
											</TableCell>
											<TableCell label="Cliente">
												{clientNames(item.clients)}
											</TableCell>
											<TableCell
												label="Processo"
												className="tabular-nums md:whitespace-nowrap"
											>
												<Proceedings items={item.proceedings} />
											</TableCell>
											<TableCell className="max-md:pt-2">
												<CaseStatusBadge status={item.status} />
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

function Proceedings({
	items,
}: {
	items: { id: string; cnjNumber: string; sealed: boolean }[];
}) {
	const [first, ...others] = items;
	if (!first)
		return <span className="text-muted-foreground">Sem processo</span>;
	return (
		<>
			<span className="whitespace-nowrap">
				{formatCnj(first.cnjNumber)}
				{items.some(({ sealed }) => sealed) && (
					<LockIcon
						role="img"
						aria-label="Segredo de justiça"
						className="text-warning ml-1.5 inline size-4 align-[-2px]"
					/>
				)}
			</span>
			{others.length > 0 && (
				<span className="text-muted-foreground block text-sm">
					e mais {others.length}
				</span>
			)}
		</>
	);
}
