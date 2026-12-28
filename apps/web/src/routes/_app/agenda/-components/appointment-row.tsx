import { Badge } from "@rito/ui/components/badge";
import { cn } from "@rito/ui/lib/utils";
import { AgentBadge } from "@/components/agent-badge.tsx";
import { KIND, KIND_ICON } from "../-labels.ts";
import type { Appointment } from "../-queries.ts";
import { timeOnDay } from "../-time.ts";
import { AppointmentLink } from "./appointment-link.tsx";

export function StatusBadge({
	item,
}: {
	item: Pick<Appointment, "status" | "proposedByAgent">;
}) {
	switch (item.status) {
		case "proposed":
			return item.proposedByAgent ? (
				<AgentBadge>Proposta da IA, falta confirmar</AgentBadge>
			) : (
				<Badge tone="warning">Falta confirmar</Badge>
			);
		case "done":
			return <Badge tone="success">Realizado</Badge>;
		case "cancelled":
			return <Badge tone="danger">Cancelado</Badge>;
		case "scheduled":
			return null;
	}
}

/** Um compromisso na lista de um dia. A linha inteira abre os detalhes. */
export function AppointmentRow({
	item,
	day,
}: {
	item: Appointment;
	day: string;
}) {
	const Icon = KIND_ICON[item.kind];
	const place = item.location ?? (item.videoUrl ? "Por videochamada" : null);
	return (
		<li
			className={cn(
				"bg-card hover:bg-accent/50 relative flex flex-col gap-x-5 gap-y-1 rounded-xl border p-4 sm:flex-row",
				item.status === "proposed" && "border-warning border-dashed",
			)}
		>
			<p
				className={cn(
					"font-semibold tabular-nums sm:w-32 sm:shrink-0",
					item.status === "done" && "text-muted-foreground",
				)}
			>
				{timeOnDay(item, day)}
			</p>
			<div className="min-w-0 space-y-0.5">
				<div className="flex flex-wrap items-center gap-x-3 gap-y-1">
					<AppointmentLink
						id={item.id}
						className="text-primary focus-visible:after:ring-ring/50 font-medium wrap-anywhere outline-none after:absolute after:inset-0 after:rounded-xl focus-visible:after:ring-3"
					>
						{item.title}
					</AppointmentLink>
					<StatusBadge item={item} />
				</div>
				<p className="text-muted-foreground flex items-start gap-1.5">
					<Icon aria-hidden className="mt-1 size-4 shrink-0" />
					<span className="min-w-0 wrap-anywhere">
						{[KIND[item.kind], place].filter(Boolean).join(", ")}
					</span>
				</p>
				{item.caseTitle && (
					<p className="text-muted-foreground wrap-anywhere">
						Caso: {item.caseTitle}
					</p>
				)}
			</div>
		</li>
	);
}
