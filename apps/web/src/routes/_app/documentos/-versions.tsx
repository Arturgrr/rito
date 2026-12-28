import { Card, CardHeader, CardTitle } from "@rito/ui/components/card";
import { cn } from "@rito/ui/lib/utils";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { AgentBadge } from "@/components/agent-badge.tsx";
import { QueryView } from "@/components/query-view.tsx";
import { formatInstant } from "@/lib/format.ts";
import { useMemberName } from "@/lib/members.ts";
import { versionsQuery } from "./-queries.ts";

export function Versions({
	id,
	latest,
	shown,
}: {
	id: string;
	latest: number;
	shown: number;
}) {
	const versions = useQuery(versionsQuery(id));
	const memberName = useMemberName();
	return (
		<Card className="gap-3">
			<CardHeader>
				<CardTitle className="text-lg">Versões</CardTitle>
			</CardHeader>
			<QueryView query={versions}>
				{(items) => (
					<ol className="-mx-2 max-h-[60dvh] space-y-1 overflow-y-auto">
						{items.map((version) => (
							<li key={version.number}>
								<Link
									to="/documentos/$id"
									params={{ id }}
									search={
										version.number === latest ? {} : { versao: version.number }
									}
									aria-current={version.number === shown ? "true" : undefined}
									className={cn(
										"hover:bg-accent focus-visible:ring-ring/50 block rounded-lg px-2 py-2 outline-none focus-visible:ring-3",
										version.number === shown && "bg-accent",
									)}
								>
									<span className="font-medium">
										Versão {version.number}
										{version.number === latest && " (atual)"}
									</span>
									<span className="text-muted-foreground block text-sm">
										{version.authorKind === "user" &&
											`${memberName(version.authorUserId)}, `}
										{formatInstant(version.createdAt)}
									</span>
									{version.authorKind === "agent" && (
										<span className="mt-1 block">
											<AgentBadge />
										</span>
									)}
									{version.note && (
										<span className="mt-1 block text-sm">{version.note}</span>
									)}
								</Link>
							</li>
						))}
					</ol>
				)}
			</QueryView>
		</Card>
	);
}
