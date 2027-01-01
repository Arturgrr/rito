import { cn } from "@rito/ui/lib/utils";
import { Link } from "@tanstack/react-router";
import { TriangleAlertIcon } from "lucide-react";
import { formatCivilDate } from "@/lib/format.ts";
import { formatDayWithWeekday } from "@/lib/relative-date.ts";
import { describeDates, describeOrigin } from "../-dates.ts";
import type { Deadline } from "../-queries.ts";
import { DeadlineBadges } from "./deadline-badges.tsx";

/** Linha de prazo que abre o detalhe. Use dentro de `<ul className="divide-y">`. */
export function DeadlineRow({
	deadline,
	today,
}: {
	deadline: Deadline;
	today: string;
}) {
	const { status, title, warnings, needsReading } = deadline;
	return (
		<li>
			<Link
				to="/prazos"
				search={{ id: deadline.id }}
				className="hover:bg-accent focus-visible:ring-ring -mx-3 flex flex-col gap-x-6 gap-y-1 rounded-lg px-3 py-3.5 outline-none focus-visible:ring-3 sm:flex-row"
			>
				<div className="shrink-0 sm:w-52">
					{/* A data provisória só ordena; mostrada, pareceria vencimento. */}
					{needsReading ? (
						<p className="font-semibold">Para ler</p>
					) : (
						<RowDate deadline={deadline} today={today} />
					)}
				</div>
				<div className="min-w-0 flex-1 space-y-1.5">
					<p className="font-medium wrap-anywhere">{title}</p>
					<p className="text-muted-foreground wrap-anywhere">
						{describeOrigin(deadline)}
					</p>
					<div className="flex flex-wrap items-center gap-2 empty:hidden">
						<DeadlineBadges deadline={deadline} />
						{status === "open" && warnings.length > 0 && (
							<span className="text-warning flex items-center gap-1.5 text-sm font-medium">
								<TriangleAlertIcon aria-hidden className="size-4" />
								{warnings.length === 1
									? "1 aviso"
									: `${warnings.length} avisos`}
							</span>
						)}
					</div>
				</div>
			</Link>
		</li>
	);
}

function RowDate({ deadline, today }: { deadline: Deadline; today: string }) {
	const { date, when, later } = describeDates(deadline, today);
	const pending = deadline.status === "proposed" || deadline.status === "open";
	return (
		<>
			<p className="font-semibold tabular-nums">{formatDayWithWeekday(date)}</p>
			{pending && (
				<p
					className={cn(
						"text-muted-foreground",
						date <= today && "text-destructive font-semibold",
					)}
				>
					{when}
				</p>
			)}
			{later && (
				<p className="text-muted-foreground tabular-nums">
					ou em {formatCivilDate(later)}
				</p>
			)}
		</>
	);
}
