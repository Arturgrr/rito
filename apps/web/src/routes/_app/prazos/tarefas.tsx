import { Card } from "@rito/ui/components/card";
import { Pagination } from "@rito/ui/components/pagination";
import { EmptyState } from "@rito/ui/components/states";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { FilterLink, FilterLinks } from "@/components/filter-link.tsx";
import { QueryView } from "@/components/query-view.tsx";
import { DeadlinesHeader } from "./-components/deadlines-header.tsx";
import { AddTask, TaskItems } from "./-components/task-list.tsx";
import { tasksQuery } from "./-queries.ts";

const search = z.object({
	situacao: z.enum(["concluidas"]).optional().catch(undefined),
	pagina: z.coerce.number().int().min(1).optional().catch(undefined),
});

export const Route = createFileRoute("/_app/prazos/tarefas")({
	validateSearch: search,
	head: () => ({ meta: [{ title: "Tarefas · Rito" }] }),
	component: Tasks,
});

function Tasks() {
	const { situacao, pagina = 1 } = Route.useSearch();
	const navigate = Route.useNavigate();
	const tasks = useQuery(
		tasksQuery({ status: situacao ? "done" : "open", page: pagina }),
	);
	const goTo = (next: number) =>
		void navigate({ search: (prev) => ({ ...prev, pagina: next }) });
	return (
		<>
			<DeadlinesHeader actions={<AddTask />} />
			<FilterLinks label="Situação das tarefas" className="mb-4">
				<FilterLink to="/prazos/tarefas" current={!situacao}>
					Em aberto
				</FilterLink>
				<FilterLink
					to="/prazos/tarefas"
					search={{ situacao: "concluidas" }}
					current={situacao === "concluidas"}
				>
					Concluídas
				</FilterLink>
			</FilterLinks>
			<QueryView query={tasks} onPageChange={goTo}>
				{({ items, total, page, pageSize }) =>
					total === 0 ? (
						<EmptyState
							title={
								situacao
									? "Nenhuma tarefa concluída"
									: "Nenhuma tarefa em aberto"
							}
						/>
					) : (
						<>
							<Card>
								<TaskItems key={`${situacao} ${page}`} tasks={items} />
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
		</>
	);
}
