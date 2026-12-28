import { Button } from "@rito/ui/components/button";
import { CardHeader, CardTitle } from "@rito/ui/components/card";
import { ConfirmAction } from "@rito/ui/components/confirm-action";
import {
	Dialog,
	DialogContent,
	DialogTrigger,
} from "@rito/ui/components/dialog";
import { toast } from "@rito/ui/components/toast";
import { cn } from "@rito/ui/lib/utils";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { PlusIcon } from "lucide-react";
import { useState } from "react";
import { AgentBadge } from "@/components/agent-badge.tsx";
import { QueryView } from "@/components/query-view.tsx";
import { api, errorMessage, unwrap } from "@/lib/api.ts";
import { formatInstant, todayInOffice } from "@/lib/format.ts";
import { describeDue, formatDayWithWeekday } from "@/lib/relative-date.ts";
import { useDecision } from "@/lib/use-decision.ts";
import { deadlinesKey, type Task, tasksQuery } from "../-queries.ts";
import { CaseLink } from "./case-link.tsx";
import { TaskForm } from "./task-form.tsx";

/** Tarefas ligadas a um prazo. A lista completa fica em `/prazos/tarefas`. */
export function TaskList({
	title,
	deadlineId,
	canAdd,
}: {
	title: string;
	deadlineId: string;
	canAdd: boolean;
}) {
	const tasks = useQuery(tasksQuery({ status: "open", deadlineId }));
	return (
		<>
			<CardHeader>
				<CardTitle>{title}</CardTitle>
				{canAdd && <AddTask deadlineId={deadlineId} />}
			</CardHeader>
			<QueryView query={tasks}>
				{({ items, total }) =>
					items.length === 0 ? (
						<p className="text-muted-foreground">Nenhuma tarefa em aberto.</p>
					) : (
						<>
							<TaskItems tasks={items} />
							{total > items.length && (
								<Link
									to="/prazos/tarefas"
									className="text-primary underline underline-offset-4"
								>
									Ver as {total} tarefas
								</Link>
							)}
						</>
					)
				}
			</QueryView>
		</>
	);
}

export function AddTask({ deadlineId }: { deadlineId?: string }) {
	const [open, setOpen] = useState(false);
	return (
		<Dialog open={open} onOpenChange={setOpen}>
			<DialogTrigger
				render={
					<Button variant={deadlineId ? "outline" : "default"}>
						<PlusIcon aria-hidden />
						Nova tarefa
					</Button>
				}
			/>
			<DialogContent title="Nova tarefa">
				<TaskForm deadlineId={deadlineId} onDone={() => setOpen(false)} />
			</DialogContent>
		</Dialog>
	);
}

export function TaskItems({ tasks }: { tasks: readonly Task[] }) {
	return (
		<ul className="divide-y">
			{tasks.map((task) => (
				<TaskItem key={task.id} task={task} />
			))}
		</ul>
	);
}

function TaskItem({ task }: { task: Task }) {
	const decide = useDecision(deadlinesKey);
	const [pending, setPending] = useState(false);
	const today = todayInOffice();
	const done = task.status === "done";
	const target = {
		params: { path: { id: task.id } },
		body: { version: task.version },
	};

	async function toggle() {
		setPending(true);
		try {
			await decide(
				() =>
					unwrap(
						done
							? api.POST("/deadlines/tasks/{id}/reopen", target)
							: api.POST("/deadlines/tasks/{id}/complete", target),
					),
				done ? "Tarefa reaberta." : "Tarefa concluída.",
			);
		} catch (error) {
			toast.error(errorMessage(error));
		} finally {
			setPending(false);
		}
	}

	return (
		<li className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2 py-3 first:pt-0 last:pb-0">
			<div className="min-w-0 flex-1 basis-60 space-y-1">
				<p className="font-medium wrap-anywhere">{task.title}</p>
				{done && task.completedAt ? (
					<p className="text-muted-foreground">
						Concluída em {formatInstant(task.completedAt)}
					</p>
				) : (
					task.dueOn && (
						<p
							className={cn(
								"text-muted-foreground tabular-nums",
								task.dueOn <= today && "text-destructive font-semibold",
							)}
						>
							{formatDayWithWeekday(task.dueOn)},{" "}
							{describeDue(task.dueOn, today)}
						</p>
					)
				)}
				{task.notes && (
					<p className="wrap-anywhere whitespace-pre-wrap">{task.notes}</p>
				)}
				{task.caseId && <CaseLink id={task.caseId} title={task.caseTitle} />}
				{task.createdByKind === "agent" && (
					<AgentBadge>Criada por IA</AgentBadge>
				)}
			</div>
			<div className="flex gap-2">
				<Button
					variant="outline"
					size="sm"
					className="h-11"
					pending={pending}
					aria-label={`${done ? "Reabrir" : "Concluir"}: ${task.title}`}
					onClick={toggle}
				>
					{done ? "Reabrir" : "Concluir"}
				</Button>
				{!done && <EditTask task={task} />}
			</div>
		</li>
	);
}

function EditTask({ task }: { task: Task }) {
	const [open, setOpen] = useState(false);
	const decide = useDecision(deadlinesKey);
	return (
		<Dialog open={open} onOpenChange={setOpen}>
			<DialogTrigger
				render={
					<Button
						variant="ghost"
						size="sm"
						className="h-11"
						aria-label={`Alterar: ${task.title}`}
					>
						Alterar
					</Button>
				}
			/>
			<DialogContent title="Alterar tarefa">
				<TaskForm task={task} onDone={() => setOpen(false)}>
					<ConfirmAction
						trigger={
							<Button variant="ghost" className="text-destructive sm:mr-auto">
								Apagar
							</Button>
						}
						title="Apagar esta tarefa?"
						description="Ela não pode ser recuperada."
						confirmLabel="Apagar"
						destructive
						onConfirm={async () => {
							try {
								await decide(
									() =>
										unwrap(
											api.DELETE("/deadlines/tasks/{id}", {
												params: { path: { id: task.id } },
											}),
										),
									"Tarefa apagada.",
								);
								setOpen(false);
							} catch (error) {
								toast.error(errorMessage(error));
								throw error;
							}
						}}
					/>
				</TaskForm>
			</DialogContent>
		</Dialog>
	);
}
