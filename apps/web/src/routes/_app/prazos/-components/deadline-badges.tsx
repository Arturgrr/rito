import { Badge } from "@rito/ui/components/badge";
import { AgentBadge } from "@/components/agent-badge.tsx";
import { mayBeRealDeadline } from "../-dates.ts";
import type { Deadline } from "../-queries.ts";

export function DeadlineBadges({
	deadline,
}: {
	deadline: Pick<
		Deadline,
		| "status"
		| "createdByKind"
		| "dueOn"
		| "computedDueOn"
		| "needsReading"
		| "title"
	>;
}) {
	const { status, createdByKind, dueOn, computedDueOn, needsReading } =
		deadline;
	const pending = status === "proposed" || status === "open";
	return (
		<>
			{status === "proposed" && !needsReading && (
				<Badge tone="warning">Falta confirmar</Badge>
			)}
			{needsReading && mayBeRealDeadline(deadline) && (
				<Badge tone="warning">Pode ter prazo</Badge>
			)}
			{status === "open" && <Badge tone="success">Confirmado</Badge>}
			{status === "done" && <Badge tone="success">Cumprido</Badge>}
			{status === "dismissed" && <Badge>Dispensado</Badge>}
			{pending && !needsReading && computedDueOn && dueOn > computedDueOn && (
				<Badge tone="danger">Depois da data calculada</Badge>
			)}
			{createdByKind === "agent" && <AgentBadge>Sugerido por IA</AgentBadge>}
			{createdByKind === "system" && status === "proposed" && !needsReading && (
				<Badge>Sugerido pelo Rito</Badge>
			)}
		</>
	);
}
