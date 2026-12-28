import { Button } from "@rito/ui/components/button";
import { Card, CardHeader, CardTitle } from "@rito/ui/components/card";
import { Notice } from "@rito/ui/components/notice";
import { cn } from "@rito/ui/lib/utils";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { type ReactNode, useState } from "react";
import { BackLink } from "@/components/back-link.tsx";
import { QueryView } from "@/components/query-view.tsx";
import { formatCivilDate, formatInstant, todayInOffice } from "@/lib/format.ts";
import { describeDue, formatDayWithWeekday } from "@/lib/relative-date.ts";
import { useSeenVersion } from "@/lib/use-seen-version.ts";
import {
	calculateQuery,
	type DeadlineDetail as Detail,
	deadlineQuery,
	type StoredCalculation,
} from "../-queries.ts";
import { CalculationMemory } from "./calculation-memory.tsx";
import { CaseLink } from "./case-link.tsx";
import { DeadlineActions } from "./deadline-actions.tsx";
import { DeadlineBadges } from "./deadline-badges.tsx";
import { DeadlineHistory } from "./deadline-history.tsx";
import { EditDeadline } from "./edit-deadline.tsx";
import { TaskList } from "./task-list.tsx";
import { Warnings } from "./warnings.tsx";

export function DeadlineDetail({ id }: { id: string }) {
	const deadline = useQuery(deadlineQuery(id));
	return (
		<div className="max-w-3xl">
			<BackLink to="/prazos">Todos os prazos</BackLink>
			<QueryView query={deadline}>
				{(data) => <Content key={data.id} deadline={data} />}
			</QueryView>
		</div>
	);
}

function Content({ deadline }: { deadline: Detail }) {
	const { seen, changed, accept } = useSeenVersion(deadline.version);
	const [editing, setEditing] = useState(false);
	const { calculation, status, warnings, excerpt, related } = deadline;
	const pending = status === "proposed" || status === "open";

	if (editing) {
		return (
			<EditDeadline
				deadline={deadline}
				version={seen}
				onClose={() => setEditing(false)}
				onSaved={(version) => {
					accept(version);
					setEditing(false);
				}}
			/>
		);
	}

	return (
		<div className="space-y-6">
			<header>
				<h1 className="text-2xl leading-tight font-semibold wrap-anywhere">
					{deadline.title}
				</h1>
				<p className="mt-1.5">
					{deadline.caseId ? (
						<CaseLink id={deadline.caseId} title={deadline.caseTitle} />
					) : (
						<span className="text-muted-foreground">Sem caso vinculado</span>
					)}
				</p>
			</header>

			{changed && (
				<Notice
					tone="danger"
					title="Este prazo mudou enquanto estava aberto na tela"
				>
					<p>Confira a data e os avisos de novo antes de decidir.</p>
					<Button variant="outline" size="sm" onClick={() => accept()}>
						Já conferi
					</Button>
				</Notice>
			)}

			<Card>
				<div>
					<div className="mb-2 flex flex-wrap gap-2 empty:hidden">
						<DeadlineBadges deadline={deadline} />
					</div>
					<DueDate deadline={deadline} />
				</div>
				{pending && warnings.length > 0 && (
					<Notice
						tone="warning"
						title={
							status === "proposed" ? "Confira antes de confirmar" : "Avisos"
						}
					>
						<Warnings items={warnings} />
					</Notice>
				)}
				{deadline.closingNote && (
					<p className="wrap-anywhere whitespace-pre-wrap">
						<span className="font-medium">
							{status === "dismissed" ? "Motivo" : "Anotação"}:
						</span>{" "}
						{deadline.closingNote}
					</p>
				)}
				{!changed && (
					<DeadlineActions
						deadline={deadline}
						version={seen}
						onChanged={accept}
					>
						{pending && (
							<Button variant="outline" onClick={() => setEditing(true)}>
								Alterar
							</Button>
						)}
					</DeadlineActions>
				)}
			</Card>

			{(excerpt || deadline.noticeId) && (
				<Card>
					<CardHeader>
						<CardTitle>
							{deadline.createdByKind === "agent"
								? "O que a IA escreveu"
								: "Trecho da publicação"}
						</CardTitle>
					</CardHeader>
					{excerpt && (
						<blockquote className="border-l-4 pl-4 leading-relaxed wrap-anywhere whitespace-pre-wrap">
							{excerpt}
						</blockquote>
					)}
					{deadline.noticeId && (
						<Link
							to="/publicacoes"
							search={{ id: deadline.noticeId }}
							className="text-primary self-start underline underline-offset-4"
						>
							Ler a publicação inteira
						</Link>
					)}
				</Card>
			)}

			{calculation ? (
				<Card>
					<CardHeader>
						<CardTitle>Como a data foi calculada</CardTitle>
					</CardHeader>
					<CalculationMemory calculation={calculation} />
					{status === "proposed" && <OtherCounting calculation={calculation} />}
				</Card>
			) : (
				<p className="text-muted-foreground">
					A data deste prazo não veio de uma conta.
				</p>
			)}

			{!pending && warnings.length > 0 && (
				<Card>
					<CardHeader>
						<CardTitle>Avisos</CardTitle>
					</CardHeader>
					<Warnings items={warnings} />
				</Card>
			)}

			{deadline.notes && (
				<Card>
					<CardHeader>
						<CardTitle>Anotações</CardTitle>
					</CardHeader>
					<p className="wrap-anywhere whitespace-pre-wrap">{deadline.notes}</p>
				</Card>
			)}

			{related.length > 0 && (
				<Card>
					<CardHeader>
						<CardTitle description="A mesma decisão foi publicada mais de uma vez. Veja qual prazo vale.">
							Prazos da outra publicação
						</CardTitle>
					</CardHeader>
					<ul className="divide-y">
						{related.map((item) => (
							<li key={item.id} className="py-2 first:pt-0 last:pb-0">
								<Link
									to="/prazos"
									search={{ id: item.id }}
									className="text-primary underline underline-offset-4"
								>
									{item.title}
								</Link>
								<p className="text-muted-foreground tabular-nums">
									{STATUS[item.status]}, {formatDayWithWeekday(item.dueOn)}
								</p>
							</li>
						))}
					</ul>
				</Card>
			)}

			<Card>
				<TaskList
					title="Tarefas deste prazo"
					deadlineId={deadline.id}
					canAdd={pending}
				/>
			</Card>

			<DeadlineHistory history={deadline.history} />
		</div>
	);
}

const STATUS = {
	proposed: "Falta confirmar",
	open: "Em aberto",
	done: "Cumprido",
	dismissed: "Dispensado",
} as const;

function DueDate({ deadline }: { deadline: Detail }) {
	const { dueOn, status, calculation, computedDueOn, closedAt } = deadline;
	const today = todayInOffice();
	const pending = status === "proposed" || status === "open";
	const calculated = calculation?.result.dueOn;
	return (
		<>
			<p className="text-2xl font-semibold tabular-nums">
				{formatDayWithWeekday(dueOn)}
			</p>
			{pending ? (
				<p
					className={cn(
						"text-lg",
						dueOn <= today
							? "text-destructive font-semibold"
							: "text-muted-foreground",
					)}
				>
					{describeDue(dueOn, today)}
				</p>
			) : (
				closedAt && (
					<p className="text-muted-foreground">
						{status === "done" ? "Cumprido" : "Dispensado"} em{" "}
						{formatInstant(closedAt)}
					</p>
				)
			)}
			{calculated && calculated !== dueOn && (
				<DateLine label="Data calculada" date={calculated} />
			)}
			{computedDueOn &&
				computedDueOn !== dueOn &&
				computedDueOn !== calculated && (
					<DateLine label="Primeira data sugerida" date={computedDueOn} />
				)}
		</>
	);
}

function DateLine({ label, date }: { label: ReactNode; date: string }) {
	return (
		<p className="mt-1 tabular-nums">
			{label}: <strong>{formatDayWithWeekday(date)}</strong>
		</p>
	);
}

/** Dias úteis ou corridos é a dúvida que mais muda a data; as duas ficam lado a lado até alguém confirmar. */
function OtherCounting({ calculation }: { calculation: StoredCalculation }) {
	const { input, result } = calculation;
	const counting =
		input.counting === "business_days" ? "calendar_days" : "business_days";
	const other = useQuery(
		calculateQuery({
			courtCode: input.courtCode,
			days: input.days,
			counting,
			doubled: input.doubled,
			...(input.availableOn && { availableOn: input.availableOn }),
			...(input.publishedOn && { publishedOn: input.publishedOn }),
			...(input.locality && { locality: input.locality }),
		}),
	);
	if (!other.data || other.data.dueOn === result.dueOn) return null;
	const earlier = other.data.dueOn < result.dueOn;
	return (
		<p className="border-t pt-4 tabular-nums">
			Se contasse em{" "}
			{counting === "calendar_days" ? "dias corridos" : "dias úteis"}, venceria{" "}
			{earlier ? "antes" : "depois"}:{" "}
			<strong>{formatCivilDate(other.data.dueOn)}</strong>.
		</p>
	);
}
