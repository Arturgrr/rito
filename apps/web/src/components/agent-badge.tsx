import { Badge } from "@rito/ui/components/badge";
import { BotIcon } from "lucide-react";

/** Marca o que um agente de IA escreveu ou fez, sempre do mesmo jeito. */
export function AgentBadge({
	children = "Escrito por IA",
}: {
	children?: string;
}) {
	return (
		<Badge tone="warning">
			<BotIcon aria-hidden />
			{children}
		</Badge>
	);
}
