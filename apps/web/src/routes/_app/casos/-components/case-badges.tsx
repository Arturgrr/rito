import { Badge } from "@rito/ui/components/badge";
import { LockIcon } from "lucide-react";
import { STATUS } from "../-labels.ts";
import type { CaseStatus } from "../-queries.ts";

export function CaseStatusBadge({ status }: { status: CaseStatus }) {
	const { label, tone } = STATUS[status];
	return <Badge tone={tone}>{label}</Badge>;
}

export function SealedBadge() {
	return (
		<Badge tone="warning">
			<LockIcon aria-hidden />
			Segredo de justiça
		</Badge>
	);
}

/** Opção de quem cadastra um processo. */
export const SEALED_LABEL = (
	<>
		Corre em segredo de justiça
		<span className="text-muted-foreground block text-sm">
			O caso fica escondido dos agentes de IA até você liberar.
		</span>
	</>
);
