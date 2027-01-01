import { Button, buttonVariants } from "@rito/ui/components/button";
import { Card, CardHeader, CardTitle } from "@rito/ui/components/card";
import { Notice } from "@rito/ui/components/notice";
import { cn } from "@rito/ui/lib/utils";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { PlusIcon } from "lucide-react";
import { QueryView } from "@/components/query-view.tsx";
import { formatCivilDate, todayInOffice } from "@/lib/format.ts";
import { formatDayWithWeekday } from "@/lib/relative-date.ts";
import { useSeenVersion } from "@/lib/use-seen-version.ts";
import { DeadlineActions } from "../../prazos/-components/deadline-actions.tsx";
import { DeadlineBadges } from "../../prazos/-components/deadline-badges.tsx";
import { Warnings } from "../../prazos/-components/warnings.tsx";
import { describeDates } from "../../prazos/-dates.ts";
import { type Deadline, noticeDeadlinesQuery } from "../../prazos/-queries.ts";
import type { NoticeDetail } from "../-queries.ts";

const POLL_MS = 3_000;
/** O Rito cria os prazos segundos depois de receber a publicação. Depois disso, a lista vazia é o que há. */
const MAX_POLLS = 10;

export function NoticeDeadlines({ notice }: { notice: NoticeDetail }) {
	const deadlines = useQuery({
		...noticeDeadlinesQuery(notice.id),
		refetchInterval: ({ state }) =>
			state.data?.length === 0 && state.dataUpdateCount < MAX_POLLS
				? POLL_MS
				: false,
	});
	return (
		<Card>
			<CardHeader>
				<CardTitle description="O Rito lê o texto e sugere. Só vale depois que você confirmar.">
					Prazos desta publicação
				</CardTitle>
				<Link
					to="/prazos/novo"
					search={{
						tribunal: notice.courtCode,
						disponibilizacao: notice.availableOn,
						publicacao: notice.id,
						...(notice.caseId && { caso: notice.caseId }),
					}}
					className={cn(buttonVariants({ variant: "outline" }))}
				>
					<PlusIcon aria-hidden />
					{deadlines.data?.length ? "Criar outro prazo" : "Criar prazo"}
				</Link>
			</CardHeader>
			<QueryView query={deadlines}>
				{(items) =>
					items.length === 0 ? (
						<p>
							Nenhum prazo sugerido até agora. Se a publicação acabou de chegar,
							o Rito ainda pode estar lendo. Confira o texto e crie o prazo se
							houver.
						</p>
					) : (
						<ul className="divide-y">
							{items.map((deadline) => (
								<NoticeDeadline key={deadline.id} deadline={deadline} />
							))}
						</ul>
					)
				}
			</QueryView>
		</Card>
	);
}

function NoticeDeadline({ deadline }: { deadline: Deadline }) {
	const { seen, changed, accept } = useSeenVersion(deadline.version);
	const { status, warnings, needsReading } = deadline;
	const { date, when, later } = describeDates(deadline, todayInOffice());
	const pending = status === "proposed" || status === "open";
	return (
		<li className="space-y-4 py-5 first:pt-0 last:pb-0">
			<div>
				<div className="mb-1.5 flex flex-wrap gap-2 empty:hidden">
					<DeadlineBadges deadline={deadline} />
				</div>
				<h3 className="text-lg font-semibold wrap-anywhere">
					{deadline.title}
				</h3>
				{/* A data provisória só serve para o Rito lembrar; mostrada, pareceria vencimento. */}
				{!needsReading && (
					<p className="tabular-nums">
						{formatDayWithWeekday(date)}
						{pending && `, ${when}`}
						{later && ` (ou em ${formatCivilDate(later)})`}
					</p>
				)}
			</div>
			{changed && (
				<Notice tone="danger" title="Este prazo mudou enquanto você lia">
					<p>Confira a data e os avisos de novo.</p>
					<Button variant="outline" size="sm" onClick={() => accept()}>
						Já conferi
					</Button>
				</Notice>
			)}
			{status === "proposed" && warnings.length > 0 && (
				<Notice tone="warning">
					<Warnings items={warnings} />
				</Notice>
			)}
			<Link
				to="/prazos"
				search={{ id: deadline.id }}
				className="text-primary inline-block underline underline-offset-4"
			>
				{needsReading ? "Definir o prazo" : "Ver a conta e o histórico"}
			</Link>
			{!changed && pending && (
				<DeadlineActions
					deadline={deadline}
					version={seen}
					onChanged={accept}
				/>
			)}
		</li>
	);
}
