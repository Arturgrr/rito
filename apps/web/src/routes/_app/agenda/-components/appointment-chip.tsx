import { cn } from "@rito/ui/lib/utils";
import { formatTime } from "@/lib/format.ts";
import { KIND, KIND_ICON } from "../-labels.ts";
import type { Appointment } from "../-queries.ts";
import { describeWhen } from "../-time.ts";
import { AppointmentLink } from "./appointment-link.tsx";

/** Versão curta para as grades de semana e mês. A borda tracejada é proposta sem confirmar. */
export function AppointmentChip({
	item,
	day,
	compact = false,
}: {
	item: Appointment;
	day: string;
	compact?: boolean;
}) {
	const time =
		item.allDay || item.startsOn !== day ? null : formatTime(item.startsAt);
	const proposed = item.status === "proposed";
	const waiting = item.proposedByAgent
		? "Proposta da IA, falta confirmar"
		: "Falta confirmar";
	const Icon = KIND_ICON[item.kind];
	return (
		<AppointmentLink
			id={item.id}
			title={item.title}
			aria-label={`${KIND[item.kind]}: ${item.title}, ${describeWhen(item)}${proposed ? `. ${waiting}` : ""}`}
			className={cn(
				"focus-visible:ring-ring/50 block rounded-md border px-2 py-1 text-sm leading-snug outline-none focus-visible:ring-3",
				proposed
					? "border-warning bg-warning-soft border-dashed"
					: item.status === "done"
						? "bg-muted text-muted-foreground border-transparent"
						: "bg-accent text-accent-foreground hover:border-primary border-transparent",
				compact ? "truncate" : "wrap-anywhere",
			)}
		>
			{compact ? (
				time && <span className="font-semibold tabular-nums">{time} </span>
			) : (
				<span className="flex min-h-5 items-center justify-between gap-2 font-semibold tabular-nums">
					{time ?? "Dia inteiro"}
					<Icon aria-hidden className="size-4 shrink-0" />
				</span>
			)}
			{item.title}
			{!compact && proposed && (
				<span className="text-warning block font-medium">{waiting}</span>
			)}
		</AppointmentLink>
	);
}
