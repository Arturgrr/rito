import { Badge } from "@rito/ui/components/badge";
import { AgentBadge } from "@/components/agent-badge.tsx";
import type { Deadline } from "../-queries.ts";

export function DeadlineBadges({
	deadline,
}: {
	deadline: Pick<
		Deadline,
		"status" | "createdByKind" | "dueOn" | "computedDueOn"
	>;
}) {
	const { status, createdByKind, dueOn, computedDueOn } = deadline;
	const pending = status === "proposed" || status === "open";
	return (
		<>
			{status === "proposed" && <Badge tone="warning">Falta confirmar</Badge>}
			{status === "done" && <Badge tone="success">Cumprido</Badge>}
			{status === "dismissed" && <Badge>Dispensado</Badge>}
			{pending && computedDueOn && dueOn > computedDueOn && (
				<Badge tone="danger">Depois da data calculada</Badge>
			)}
			{createdByKind === "agent" && <AgentBadge>Sugerido por IA</AgentBadge>}
			{createdByKind === "system" && status === "proposed" && (
				<Badge>Sugerido pelo Rito</Badge>
			)}
		</>
	);
}
