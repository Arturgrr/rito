import type { paths } from "@rito/api-client";
import { Badge } from "@rito/ui/components/badge";
import { Card, CardHeader, CardTitle } from "@rito/ui/components/card";
import { Notice } from "@rito/ui/components/notice";
import { PageHeader } from "@rito/ui/components/page-header";
import { addDays } from "@rito/ui/lib/civil-date";
import { cn } from "@rito/ui/lib/utils";
import {
	queryOptions,
	type UseQueryResult,
	useQuery,
} from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { AgentBadge } from "@/components/agent-badge.tsx";
import { FailedTasksNotice } from "@/components/failed-tasks-notice.tsx";
import { LimitedList } from "@/components/limited-list.tsx";
import { QueryView } from "@/components/query-view.tsx";
import { allPages } from "@/lib/all-pages.ts";
import { api, unwrap } from "@/lib/api.ts";
import { failedTasksQuery } from "@/lib/failed-tasks.ts";
import {
	formatCivilDate,
	formatCivilDateLong,
	formatTime,
	todayInOffice,
} from "@/lib/format.ts";
import { DeadlineRow } from "../prazos/-components/deadline-row.tsx";
import { TaskItems } from "../prazos/-components/task-list.tsx";
import {
	boardQuery,
	type Deadline,
	deadlinesOfNoticesQuery,
	REFRESH_MS,
	tasksQuery,
} from "../prazos/-queries.ts";
import { GuideCard } from "../primeiros-passos/-components/guide-card.tsx";
import { HandleOlder } from "../publicacoes/-components/handle-older.tsx";
import { NoticeRow } from "../publicacoes/-components/notice-row.tsx";
import { SyncStatus } from "../publicacoes/-components/sync-status.tsx";
import {
	type NoticeItem,
	type SyncOverview,
	syncQuery,
	waitingNoticesQuery,
} from "../publicacoes/-queries.ts";
import { summarizeSync } from "../publicacoes/-sync.ts";
import {
	type Board,
	describeNothing,
	emptyDeadlineLists,
	laterProposals,
	type NoticeToRead,
	splitNotices,
} from "./-summary.ts";

export const Route = createFileRoute("/_app/hoje/")({
	head: () => ({ meta: [{ title: "Hoje · Rito" }] }),
	component: Today,
});

type Appointment =
	paths["/agenda/appointments"]["get"]["responses"][200]["content"]["application/json"]["items"][number];

const appointmentsQuery = (from: string, to: string) =>
	queryOptions({
		queryKey: ["agenda", "today", from, to],
		queryFn: ({ signal }) =>
			allPages((page) =>
				unwrap(
					api.GET("/agenda/appointments", {
						params: { query: { from, to, ...page } },
						signal,
					}),
				),
			),
		select: (items) =>
			items.filter(
				({ status }) => status === "scheduled" || status === "proposed",
			),
		refetchInterval: REFRESH_MS,
	});

function Today() {
	const today = todayInOffice();
	const weekEnd = addDays(today, 7);
	const sync = useQuery(syncQuery);
	const board = useQuery(boardQuery);
	const notices = useQuery(waitingNoticesQuery);
	const oldest = notices.data?.map(({ availableOn }) => availableOn).sort()[0];
	const deadlines = useQuery({
		...deadlinesOfNoticesQuery(oldest ?? today),
		enabled: notices.isSuccess,
	});
	const split =
		notices.data &&
		deadlines.data &&
		splitNotices(notices.data, deadlines.data);
	const agenda = useQuery(appointmentsQuery(today, addDays(today, 1)));
	const tasks = useQuery(tasksQuery({ status: "open", to: weekEnd }));
	const failed = useQuery(failedTasksQuery);

	return (
		<div className="max-w-4xl">
			<PageHeader
				title="Hoje"
				description={
					<span className="block first-letter:uppercase">
						{formatCivilDateLong(today)}
					</span>
				}
			/>
			<div className="space-y-6">
				<FailedTasksNotice />
				<SyncStatus />
				<NothingPending
					sync={sync}
					board={board}
					notices={notices}
					deadlines={deadlines}
					unread={split ? split.toRead.length + split.loose.length : undefined}
					agenda={agenda}
					tasks={tasks}
					failed={failed}
				/>
				<Block query={board} title="Prazos">
					{(data) => (
						<>
							<DeadlineSection
								title="Prazos vencidos"
								section={data.overdue}
								today={data.today}
								urgent
							/>
							<DeadlineSection
								title="Vencem hoje"
								section={data.dueToday}
								today={data.today}
								urgent
							/>
							<DeadlineSection
								title="Vencem nos próximos 7 dias"
								section={data.nextSevenDays}
								today={data.today}
							/>
						</>
					)}
				</Block>
				<HandleOlder />
				<Block query={notices} title="Publicações para ler">
					{(items) =>
						split ? (
							<ToRead {...split} today={today} />
						) : deadlines.isError ? (
							<Notices title="Publicações esperando decisão" items={items} />
						) : (
							<p role="status" className="text-muted-foreground">
								Carregando: publicações para ler…
							</p>
						)
					}
				</Block>
				{split && <Decided count={split.decided.length} />}
				{board.data && (
					<DeadlineSection
						title="Outras sugestões de prazo para confirmar"
						section={laterProposals(board.data)}
						today={board.data.today}
					/>
				)}
				<Block query={agenda} title="Agenda de hoje e amanhã">
					{(items) => <Agenda items={items} today={today} />}
				</Block>
				<Block query={tasks} title="Tarefas">
					{({ items, total }) =>
						total > 0 && (
							<Section
								title={`Tarefas até ${formatCivilDate(weekEnd)}`}
								count={total}
							>
								<TaskItems tasks={items} />
								<MoreLink to="/prazos/tarefas">Ver todas as tarefas</MoreLink>
							</Section>
						)
					}
				</Block>
				<GuideCard />
			</div>
		</div>
	);
}

/** Falha aparece no lugar da seção. Seção vazia some, e quem conta isso é `NothingPending`. */
function Block<Data>({
	query,
	title,
	children,
}: {
	query: UseQueryResult<Data>;
	title: string;
	children: (data: Data) => ReactNode;
}) {
	if (query.data === undefined && query.isError) {
		return (
			<Section title={title}>
				<QueryView query={query}>{children}</QueryView>
			</Section>
		);
	}
	return (
		<QueryView
			query={query}
			loading={
				<p role="status" className="text-muted-foreground">
					Carregando: {title.toLowerCase()}…
				</p>
			}
		>
			{children}
		</QueryView>
	);
}

function Section({
	title,
	count,
	urgent = false,
	children,
}: {
	title: string;
	count?: number;
	urgent?: boolean;
	children: ReactNode;
}) {
	return (
		<Card className={cn(urgent && "border-destructive")}>
			<CardHeader>
				<CardTitle className={cn(urgent && "text-destructive")}>
					{title}
					{count !== undefined && ` (${count})`}
				</CardTitle>
			</CardHeader>
			{children}
		</Card>
	);
}

const settled = <Data,>(query: UseQueryResult<Data>) =>
	query.isError ? undefined : query.data;

/** Diz o que está vazio. Só fala do que foi mesmo consultado agora. */
function NothingPending(queries: {
	sync: UseQueryResult<SyncOverview>;
	board: UseQueryResult<Board>;
	notices: UseQueryResult<unknown[]>;
	deadlines: UseQueryResult<unknown[]>;
	/** Publicações e lembretes por ler. */
	unread: number | undefined;
	agenda: UseQueryResult<unknown[]>;
	tasks: UseQueryResult<{ total: number }>;
	failed: UseQueryResult<unknown[]>;
}) {
	const sync = settled(queries.sync);
	const board = settled(queries.board);
	const notices = settled(queries.notices);
	const agenda = settled(queries.agenda);
	const tasks = settled(queries.tasks);
	if (!board || !notices || !agenda || !tasks) return null;
	// Sem saber quais já têm prazo, toda publicação conta como por ler.
	const unread = settled(queries.deadlines)
		? queries.unread
		: queries.deadlines.isError
			? notices.length
			: undefined;
	if (unread === undefined) return null;

	const reliable = sync !== undefined && summarizeSync(sync).reliable;
	const noDeadlines = emptyDeadlineLists(board, unread);
	const checks: [boolean, string][] = [
		// Sem consulta confiável ao tribunal, lista vazia não quer dizer nada.
		[
			notices.length + unread + board.readings.total === 0 && reliable,
			"nenhuma publicação esperando decisão",
		],
		[agenda.length === 0, "nenhum compromisso hoje nem amanhã"],
	];
	const text = describeNothing([
		...noDeadlines,
		...checks.filter(([empty]) => empty).map(([, name]) => name),
	]);
	if (!text) return null;
	const allClear =
		noDeadlines.length === 3 &&
		checks.every(([empty]) => empty) &&
		tasks.total === 0 &&
		board.toConfirm.total === 0 &&
		// Com tarefa interna parada, o que falta pode nem ter chegado às listas.
		settled(queries.failed)?.length === 0;
	return allClear ? (
		<Notice tone="success" title="Tudo em dia">
			<p>{text}</p>
		</Notice>
	) : (
		<p className="text-muted-foreground">{text}</p>
	);
}

function DeadlineSection({
	title,
	section: { items, total },
	today,
	urgent = false,
}: {
	title: string;
	section: Board["overdue"];
	today: string;
	urgent?: boolean;
}) {
	if (total === 0) return null;
	return (
		<Section title={title} count={total} urgent={urgent}>
			<LimitedList items={items} limit={5}>
				{(deadline) => (
					<DeadlineRow key={deadline.id} deadline={deadline} today={today} />
				)}
			</LimitedList>
			{total > items.length && (
				<MoreLink to="/prazos">Ver os {total} prazos</MoreLink>
			)}
		</Section>
	);
}

function ToRead({
	toRead,
	loose,
	today,
}: {
	toRead: readonly NoticeToRead[];
	loose: readonly Deadline[];
	today: string;
}) {
	const total = toRead.length + loose.length;
	if (total === 0) return null;
	return (
		<Section title="Publicações para ler" count={total}>
			<p>Ninguém conferiu ainda se há prazo nelas. As mais novas primeiro.</p>
			{toRead.length > 0 && (
				<LimitedList items={toRead} limit={5}>
					{({ notice, possible }) => (
						<NoticeRow key={notice.id} notice={notice}>
							{possible.length > 0 && (
								<Badge tone="warning">
									Pode ter prazo: {possible.join(", ")}
								</Badge>
							)}
						</NoticeRow>
					)}
				</LimitedList>
			)}
			{loose.length > 0 && (
				<>
					<p className="font-medium">
						Já saíram da lista de publicações, mas o prazo não foi conferido:
					</p>
					<LimitedList items={loose} limit={5}>
						{(deadline) => (
							<DeadlineRow
								key={deadline.id}
								deadline={deadline}
								today={today}
							/>
						)}
					</LimitedList>
				</>
			)}
		</Section>
	);
}

/** Só a contagem: os prazos destas já estão nas listas por data. */
function Decided({ count }: { count: number }) {
	if (count === 0) return null;
	return (
		<Section title="Publicações para marcar como tratadas" count={count}>
			<p>
				{count === 1
					? "O Rito já tem prazo para ela. Confira e marque como tratada."
					: "O Rito já tem prazo para elas. Confira e marque como tratadas."}
			</p>
			<MoreLink to="/publicacoes">Ver publicações</MoreLink>
		</Section>
	);
}

/** Só quando não deu para saber quais já têm prazo. */
function Notices({
	title,
	items,
}: {
	title: string;
	items: readonly NoticeItem[];
}) {
	if (items.length === 0) return null;
	return (
		<Section title={title} count={items.length}>
			<Notice tone="warning">
				Não deu para conferir quais destas publicações estão sem prazo.
			</Notice>
			<LimitedList items={items} limit={5}>
				{(notice) => <NoticeRow key={notice.id} notice={notice} />}
			</LimitedList>
		</Section>
	);
}

function Agenda({
	items,
	today,
}: {
	items: readonly Appointment[];
	today: string;
}) {
	if (items.length === 0) return null;
	return (
		<Section title="Agenda de hoje e amanhã" count={items.length}>
			<ul className="-my-3.5 divide-y">
				{items.map((item) => (
					<li key={item.id}>
						<Link
							to="/agenda"
							search={{ id: item.id }}
							className="hover:bg-accent focus-visible:ring-ring -mx-3 flex flex-col gap-x-6 gap-y-1 rounded-lg px-3 py-3.5 outline-none focus-visible:ring-3 sm:flex-row"
						>
							<p className="shrink-0 font-semibold tabular-nums sm:w-44">
								{item.startsOn <= today ? "Hoje" : "Amanhã"}
								{item.allDay
									? ", o dia todo"
									: `, ${formatTime(item.startsAt)}`}
							</p>
							<div className="min-w-0 flex-1 space-y-1">
								<p className="font-medium wrap-anywhere">{item.title}</p>
								{(item.location ?? item.caseTitle) && (
									<p className="text-muted-foreground wrap-anywhere">
										{[item.location, item.caseTitle].filter(Boolean).join(". ")}
									</p>
								)}
								{item.status === "proposed" && (
									<div className="flex flex-wrap gap-2">
										<Badge tone="warning">Falta confirmar</Badge>
										{item.proposedByAgent && (
											<AgentBadge>Sugerido por IA</AgentBadge>
										)}
									</div>
								)}
							</div>
						</Link>
					</li>
				))}
			</ul>
		</Section>
	);
}

function MoreLink({
	to,
	children,
}: {
	to: "/prazos" | "/prazos/tarefas" | "/publicacoes";
	children: ReactNode;
}) {
	return (
		<Link
			to={to}
			className="text-primary self-start underline underline-offset-4"
		>
			{children}
		</Link>
	);
}
