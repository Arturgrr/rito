import { buttonVariants } from "@rito/ui/components/button";
import { Card, CardHeader, CardTitle } from "@rito/ui/components/card";
import { Pagination } from "@rito/ui/components/pagination";
import { EmptyState } from "@rito/ui/components/states";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { PlusIcon } from "lucide-react";
import { z } from "zod";
import { FilterLink, FilterLinks } from "@/components/filter-link.tsx";
import { LimitedList } from "@/components/limited-list.tsx";
import { QueryView } from "@/components/query-view.tsx";
import { todayInOffice } from "@/lib/format.ts";
import { DeadlineDetail } from "./-components/deadline-detail.tsx";
import { DeadlineRow } from "./-components/deadline-row.tsx";
import { DeadlinesHeader } from "./-components/deadlines-header.tsx";
import { groupDeadlines } from "./-grouping.ts";
import { closedQuery, type Deadline, pendingQuery } from "./-queries.ts";

const search = z.object({
	/** Abre um prazo. As notificações apontam para cá. */
	id: z.uuid().optional().catch(undefined),
	situacao: z.enum(["cumpridos", "dispensados"]).optional().catch(undefined),
	pagina: z.coerce.number().int().min(1).optional().catch(undefined),
});

export const Route = createFileRoute("/_app/prazos/")({
	validateSearch: search,
	head: () => ({ meta: [{ title: "Prazos · Rito" }] }),
	component: Deadlines,
});

const SITUATIONS = [
	{ value: undefined, label: "Em aberto" },
	{ value: "cumpridos", label: "Cumpridos" },
	{ value: "dispensados", label: "Dispensados" },
] as const;

function Deadlines() {
	const { id, situacao } = Route.useSearch();
	if (id) return <DeadlineDetail id={id} />;
	return (
		<>
			<DeadlinesHeader
				actions={
					<Link to="/prazos/novo" className={buttonVariants()}>
						<PlusIcon aria-hidden />
						Novo prazo
					</Link>
				}
			/>
			<FilterLinks label="Situação dos prazos" className="mb-4">
				{SITUATIONS.map(({ value, label }) => (
					<FilterLink
						key={label}
						to="/prazos"
						search={value ? { situacao: value } : {}}
						current={value === situacao}
					>
						{label}
					</FilterLink>
				))}
			</FilterLinks>
			{situacao ? (
				<Closed status={situacao === "cumpridos" ? "done" : "dismissed"} />
			) : (
				<Pending />
			)}
		</>
	);
}

function Pending() {
	const pending = useQuery(pendingQuery);
	return (
		<QueryView query={pending}>
			{({ today, items }) => {
				if (items.length === 0) {
					return <EmptyState title="Nenhum prazo em aberto" />;
				}
				const groups = groupDeadlines(items, today);
				return (
					<div className="space-y-6">
						<Section title="Vencidos" items={groups.overdue} today={today} />
						<Section title="Vencem hoje" items={groups.today} today={today} />
						<Section
							title="Próximos 7 dias"
							items={groups.week}
							today={today}
						/>
						<Section
							title="Outras sugestões para confirmar"
							description="Sugestões do Rito ou da IA que só vencem depois."
							items={groups.toConfirm}
							today={today}
						/>
						<Section title="Depois" items={groups.later} today={today} />
						<Section
							title="Publicações para ler"
							description="O Rito não achou um prazo claro nelas. Leia e decida se há algo a cumprir."
							items={groups.readings}
							today={today}
						/>
					</div>
				);
			}}
		</QueryView>
	);
}

function Section({
	title,
	description,
	items,
	today,
}: {
	title: string;
	description?: string;
	items: readonly Deadline[];
	today: string;
}) {
	if (items.length === 0) return null;
	return (
		<Card>
			<CardHeader>
				<CardTitle description={description}>
					{title} ({items.length})
				</CardTitle>
			</CardHeader>
			<LimitedList items={items}>
				{(deadline) => (
					<DeadlineRow key={deadline.id} deadline={deadline} today={today} />
				)}
			</LimitedList>
		</Card>
	);
}

function Closed({ status }: { status: "done" | "dismissed" }) {
	const { pagina = 1 } = Route.useSearch();
	const navigate = Route.useNavigate();
	const closed = useQuery(closedQuery(status, pagina));
	const goTo = (next: number) =>
		navigate({ search: (prev) => ({ ...prev, pagina: next }) });
	return (
		<QueryView query={closed} onPageChange={goTo}>
			{({ items, total, page, pageSize }) =>
				total === 0 ? (
					<EmptyState
						title={
							status === "done"
								? "Nenhum prazo cumprido"
								: "Nenhum prazo dispensado"
						}
					/>
				) : (
					<>
						<Card>
							<ul className="-my-3.5 divide-y">
								{items.map((deadline) => (
									<DeadlineRow
										key={deadline.id}
										deadline={deadline}
										today={todayInOffice()}
									/>
								))}
							</ul>
						</Card>
						<Pagination
							page={page}
							pageSize={pageSize}
							total={total}
							onPageChange={goTo}
						/>
					</>
				)
			}
		</QueryView>
	);
}
