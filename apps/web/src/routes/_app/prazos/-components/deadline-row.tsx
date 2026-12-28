import { cn } from "@rito/ui/lib/utils";
import { Link } from "@tanstack/react-router";
import { TriangleAlertIcon } from "lucide-react";
import { formatCivilDate } from "@/lib/format.ts";
import { describeDue, formatDayWithWeekday } from "@/lib/relative-date.ts";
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
	const { dueOn, status, title, caseTitle, caseId, warnings, alternative } =
		deadline;
	const pending = status === "proposed" || status === "open";
	const mayBeEarlier =
		status === "proposed" && alternative && alternative.dueOn < dueOn;
	return (
		<li>
			<Link
				to="/prazos"
				search={{ id: deadline.id }}
				className="hover:bg-accent focus-visible:ring-ring/50 -mx-3 flex flex-col gap-x-6 gap-y-1 rounded-lg px-3 py-3.5 outline-none focus-visible:ring-3 sm:flex-row"
			>
				<div className="shrink-0 sm:w-52">
					<p className="font-semibold tabular-nums">
						{formatDayWithWeekday(dueOn)}
					</p>
					{pending && (
						<p
							className={cn(
								"text-muted-foreground",
								dueOn <= today && "text-destructive font-semibold",
							)}
						>
							{describeDue(dueOn, today)}
						</p>
					)}
					{mayBeEarlier && (
						<p
							className={cn(
								"font-medium tabular-nums",
								alternative.dueOn <= today && "text-destructive",
							)}
						>
							Pode ser antes: {formatCivilDate(alternative.dueOn)}
						</p>
					)}
				</div>
				<div className="min-w-0 flex-1 space-y-1.5">
					<p className="font-medium wrap-anywhere">{title}</p>
					<p className="text-muted-foreground">
						{caseTitle ?? (caseId ? "Caso vinculado" : "Sem caso vinculado")}
					</p>
					<div className="flex flex-wrap items-center gap-2 empty:hidden">
						<DeadlineBadges deadline={deadline} />
						{status === "open" && warnings.length > 0 && (
							<span className="text-warning flex items-center gap-1.5 text-sm font-medium">
								<TriangleAlertIcon aria-hidden className="size-4" />
								{warnings.length === 1
									? "1 aviso para ler"
									: `${warnings.length} avisos para ler`}
							</span>
						)}
					</div>
				</div>
			</Link>
		</li>
	);
}
