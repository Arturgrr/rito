import { Button, buttonVariants } from "@rito/ui/components/button";
import { Card } from "@rito/ui/components/card";
import { DateField } from "@rito/ui/components/date-field";
import { Field } from "@rito/ui/components/field";
import { PageHeader } from "@rito/ui/components/page-header";
import { Pagination } from "@rito/ui/components/pagination";
import { Select } from "@rito/ui/components/select";
import { EmptyState, LoadingState } from "@rito/ui/components/states";
import { isCivilDate } from "@rito/ui/lib/civil-date";
import { cn } from "@rito/ui/lib/utils";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { PlusIcon, SlidersHorizontalIcon } from "lucide-react";
import { useState } from "react";
import { z } from "zod";
import { FilterLink, FilterLinks } from "@/components/filter-link.tsx";
import { QueryView } from "@/components/query-view.tsx";
import { SearchField } from "@/components/search-field.tsx";
import { useCaseTitles } from "@/lib/case-client.ts";
import { COURTS } from "@/lib/courts.ts";
import { NoticeDetail } from "./-components/notice-detail.tsx";
import { NoticeRow } from "./-components/notice-row.tsx";
import { SyncStatus } from "./-components/sync-status.tsx";
import { type NoticeItem, noticesQuery, syncQuery } from "./-queries.ts";
import { summarizeSync } from "./-sync.ts";

const search = z.object({
	/** Abre uma publicação. As notificações apontam para cá. */
	id: z.uuid().optional().catch(undefined),
	situacao: z.enum(["tratadas", "todas"]).optional().catch(undefined),
	tribunal: z
		.string()
		.regex(/^[A-Z]{2,5}\d{0,2}$/)
		.optional()
		.catch(undefined),
	de: z.iso.date().optional().catch(undefined),
	ate: z.iso.date().optional().catch(undefined),
	busca: z.string().trim().max(200).optional().catch(undefined),
	pagina: z.coerce.number().int().min(1).optional().catch(undefined),
});
type Search = z.output<typeof search>;

export const Route = createFileRoute("/_app/publicacoes/")({
	validateSearch: search,
	head: () => ({ meta: [{ title: "Publicações · Rito" }] }),
	component: Notices,
});

const SITUATIONS = [
	{ value: undefined, label: "Esperando decisão" },
	{ value: "tratadas", label: "Tratadas" },
	{ value: "todas", label: "Todas" },
] as const;

function Notices() {
	const { id, ...filters } = Route.useSearch();
	if (id) return <NoticeDetail id={id} listSearch={filters} />;
	return (
		<>
			<PageHeader
				title="Publicações"
				actions={
					<Link
						to="/publicacoes/nova"
						className={cn(buttonVariants({ variant: "outline" }))}
					>
						<PlusIcon aria-hidden />
						Cadastrar publicação
					</Link>
				}
			/>
			<div className="mb-6">
				<SyncStatus />
			</div>
			<Filters />
			<NoticeList />
		</>
	);
}

function Filters() {
	const { situacao, tribunal, de, ate, busca } = Route.useSearch();
	const navigate = Route.useNavigate();
	const [open, setOpen] = useState(Boolean(tribunal || de || ate));
	// Filtro novo sempre volta para a primeira página.
	const change = (next: Partial<Search>) =>
		navigate({
			search: (prev) => ({ ...prev, pagina: undefined, ...next }),
			replace: true,
		});
	return (
		<div className="mb-4 space-y-4">
			<FilterLinks label="Situação das publicações">
				{SITUATIONS.map(({ value, label }) => (
					<FilterLink
						key={label}
						to="/publicacoes"
						search={(prev) => ({
							...prev,
							situacao: value,
							pagina: undefined,
						})}
						current={value === situacao}
					>
						{label}
					</FilterLink>
				))}
			</FilterLinks>
			<div className="flex flex-wrap gap-3">
				<SearchField
					label="Buscar nas publicações"
					placeholder="Processo, vara ou palavra do texto"
					value={busca ?? ""}
					onSearch={(text) => change({ busca: text || undefined })}
				/>
				<Button
					variant="outline"
					aria-expanded={open}
					onClick={() => setOpen(!open)}
				>
					<SlidersHorizontalIcon aria-hidden />
					Filtros
				</Button>
			</div>
			{open && (
				<div className="flex flex-wrap items-end gap-4">
					<Field label="Tribunal" className="w-full sm:w-52">
						<Select
							value={tribunal ?? "todos"}
							onValueChange={(value) =>
								change({ tribunal: value === "todos" ? undefined : value })
							}
							options={[{ value: "todos", label: "Todos" }, ...COURTS]}
						/>
					</Field>
					<PeriodField
						label="Disponibilizada desde"
						value={de}
						onChange={(value) => change({ de: value })}
					/>
					<PeriodField
						label="Até"
						value={ate}
						onChange={(value) => change({ ate: value })}
					/>
					{(tribunal || de || ate) && (
						<Button
							variant="ghost"
							onClick={() =>
								change({ tribunal: undefined, de: undefined, ate: undefined })
							}
						>
							Limpar filtros
						</Button>
					)}
				</div>
			)}
		</div>
	);
}

/** Só muda a lista quando a data está completa. */
function PeriodField({
	label,
	value,
	onChange,
}: {
	label: string;
	value: string | undefined;
	onChange: (value: string | undefined) => void;
}) {
	const [draft, setDraft] = useState(value ?? "");
	const [applied, setApplied] = useState(value);
	// A URL mudou por fora (voltar, limpar): o campo acompanha.
	if (applied !== value) {
		setApplied(value);
		setDraft(value ?? "");
	}
	const incomplete = draft !== "" && !isCivilDate(draft);
	return (
		<Field label={label} className="w-full sm:w-52">
			<DateField
				value={draft}
				onValueChange={(next) => {
					setDraft(next);
					const settled = isCivilDate(next) ? next : undefined;
					if (settled === value || (next !== "" && !settled)) return;
					setApplied(settled);
					onChange(settled);
				}}
			/>
			{incomplete && (
				<span className="text-muted-foreground text-sm">
					Data incompleta, ainda sem efeito.
				</span>
			)}
		</Field>
	);
}

function NoticeList() {
	const { situacao, tribunal, de, ate, busca, pagina } = Route.useSearch();
	const navigate = Route.useNavigate();
	const notices = useQuery(
		noticesQuery({
			...(situacao !== "todas" && {
				handled: situacao === "tratadas" ? "true" : "false",
			}),
			...(tribunal && { courtCode: tribunal }),
			...(de && { from: de }),
			...(ate && { to: ate }),
			...(busca && { text: busca }),
			page: pagina ?? 1,
		}),
	);
	const filtered = Boolean(tribunal || de || ate || busca);
	return (
		<QueryView query={notices}>
			{({ items, total, page, pageSize }) =>
				total === 0 ? (
					<NothingFound filtered={filtered} situation={situacao} />
				) : (
					<>
						<Rows items={items} />
						<Pagination
							page={page}
							pageSize={pageSize}
							total={total}
							onPageChange={(next) =>
								navigate({ search: (prev) => ({ ...prev, pagina: next }) })
							}
						/>
					</>
				)
			}
		</QueryView>
	);
}

function Rows({ items }: { items: readonly NoticeItem[] }) {
	const titles = useCaseTitles(items.map(({ caseId }) => caseId));
	const listSearch = Route.useSearch();
	return (
		<Card>
			<ul className="-my-4 divide-y">
				{items.map((notice) => (
					<NoticeRow
						key={notice.id}
						notice={notice}
						caseTitle={titles.get(notice.caseId ?? "") ?? null}
						listSearch={listSearch}
						showWaiting={listSearch.situacao === "todas"}
					/>
				))}
			</ul>
		</Card>
	);
}

/** Lista vazia só vale como "nada esperando" se o DJEN foi mesmo consultado. */
function NothingFound({
	filtered,
	situation,
}: {
	filtered: boolean;
	situation: Search["situacao"];
}) {
	const sync = useQuery(syncQuery);
	if (filtered) {
		return (
			<EmptyState
				title="Nenhuma publicação com esses filtros"
				description="Mude a busca ou limpe os filtros."
			/>
		);
	}
	if (situation) {
		return (
			<EmptyState
				title={
					situation === "tratadas"
						? "Nenhuma publicação tratada"
						: "Nenhuma publicação recebida"
				}
			/>
		);
	}
	if (sync.isPending) return <LoadingState />;
	const reliable = sync.isSuccess && summarizeSync(sync.data).reliable;
	return reliable ? (
		<EmptyState title="Nenhuma publicação esperando decisão" />
	) : (
		<EmptyState
			title="Nada esperando entre as que o Rito recebeu"
			description="Isso não quer dizer que não há publicação nova: veja o aviso acima sobre o DJEN."
		/>
	);
}
