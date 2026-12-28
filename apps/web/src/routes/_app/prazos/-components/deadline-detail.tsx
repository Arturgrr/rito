import { Button } from "@rito/ui/components/button";
import { Card, CardHeader, CardTitle } from "@rito/ui/components/card";
import { Notice } from "@rito/ui/components/notice";
import { cn } from "@rito/ui/lib/utils";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { type ReactNode, useState } from "react";
import { BackLink } from "@/components/back-link.tsx";
import { Disclosure } from "@/components/disclosure.tsx";
import { QueryView } from "@/components/query-view.tsx";
import { formatCivilDate, formatInstant, todayInOffice } from "@/lib/format.ts";
import { formatDayWithWeekday } from "@/lib/relative-date.ts";
import { useSeenVersion } from "@/lib/use-seen-version.ts";
import { explainMissingCalculation } from "../-calculation.ts";
import { describeDates, describeOrigin } from "../-dates.ts";
import { groupRelated } from "../-grouping.ts";
import { type DeadlineDetail as Detail, deadlineQuery } from "../-queries.ts";
import { CalculationMemory } from "./calculation-memory.tsx";
import { CaseLink } from "./case-link.tsx";
import { DeadlineActions } from "./deadline-actions.tsx";
import { DeadlineBadges } from "./deadline-badges.tsx";
import { DeadlineHistory } from "./deadline-history.tsx";
import { EditDeadline } from "./edit-deadline.tsx";
import { PossibleDates } from "./possible-dates.tsx";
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
	// Quem confirmou já respondeu às dúvidas da conta. Aviso que chegou depois continua em cima.
	const answered =
		status === "open"
			? warnings.filter((text) => calculation?.result.warnings.includes(text))
			: [];
	const current = warnings.filter((text) => !answered.includes(text));

	if (editing) {
		return (
			<EditDeadline
				deadline={deadline}
				version={seen}
				changed={changed}
				onAccept={() => accept()}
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
						<span className="text-muted-foreground tabular-nums">
							{describeOrigin(deadline)}
						</span>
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
				{status === "proposed" && (
					<PossibleDates
						calculation={calculation}
						alternative={deadline.alternative}
					/>
				)}
				{pending && current.length > 0 && (
					<Notice
						tone="warning"
						title={
							deadline.needsReading
								? "Por que precisa ler"
								: status === "proposed"
									? "Confira antes de confirmar"
									: "Avisos"
						}
					>
						<Warnings items={current} />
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
						calculation={calculation}
					>
						{pending && (
							<Button variant="outline" onClick={() => setEditing(true)}>
								{deadline.needsReading ? "Definir o prazo" : "Alterar"}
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
					{answered.length > 0 && (
						<Disclosure title="Avisos que a conta tinha antes de confirmar">
							<Warnings items={answered} />
						</Disclosure>
					)}
				</Card>
			) : (
				// Para ler: os avisos lá em cima já explicam.
				!deadline.needsReading && (
					<p className="text-muted-foreground">
						{explainMissingCalculation(deadline.basis)}
					</p>
				)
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

			{groupRelated(related).map((group) => (
				<Related key={group.title} {...group} />
			))}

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

function Related({
	title,
	description,
	items,
}: ReturnType<typeof groupRelated>[number]) {
	return (
		<Card>
			<CardHeader>
				<CardTitle description={description}>{title}</CardTitle>
			</CardHeader>
			<ul className="divide-y">
				{items.map((item) => (
					<li key={item.id} className="py-2 first:pt-0 last:pb-0">
						<Link
							to="/prazos"
							search={{ id: item.id }}
							className="text-primary underline underline-offset-4"
						>
							{item.title}
						</Link>
						<p className="text-muted-foreground tabular-nums">
							{STATUS[item.status]}, {formatDayWithWeekday(item.earliestOn)}
						</p>
					</li>
				))}
			</ul>
		</Card>
	);
}

function DueDate({ deadline }: { deadline: Detail }) {
	const { dueOn, status, calculation, computedDueOn, closedAt } = deadline;
	const today = todayInOffice();
	const pending = status === "proposed" || status === "open";
	const calculated = calculation?.result.dueOn;
	const { date, when, later } = describeDates(deadline, today);
	if (deadline.needsReading) {
		return <p className="text-2xl font-semibold">Publicação para ler</p>;
	}
	return (
		<>
			<p className="text-2xl font-semibold tabular-nums">
				{formatDayWithWeekday(date)}
			</p>
			{pending ? (
				<p
					className={cn(
						"text-lg tabular-nums",
						date <= today
							? "text-destructive font-semibold"
							: "text-muted-foreground",
					)}
				>
					{when}
					{later && ` (ou em ${formatCivilDate(later)})`}
				</p>
			) : (
				closedAt && (
					<p className="text-muted-foreground">
						{status === "done" ? "Cumprido" : "Dispensado"} em{" "}
						{formatInstant(closedAt)}
					</p>
				)
			)}
			{!later && calculated && calculated !== dueOn && (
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
