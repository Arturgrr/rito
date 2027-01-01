import { Button } from "@rito/ui/components/button";
import { Card, CardHeader, CardTitle } from "@rito/ui/components/card";
import { ConfirmAction } from "@rito/ui/components/confirm-action";
import { EmptyState } from "@rito/ui/components/states";
import { toast } from "@rito/ui/components/toast";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { AgentExamples } from "@/components/agent-examples.tsx";
import { AgentLimits } from "@/components/agent-limits.tsx";
import { QueryView } from "@/components/query-view.tsx";
import { api, unwrap } from "@/lib/api.ts";
import { formatInstant } from "@/lib/format.ts";
import { ConnectInstructions } from "./-components/connect-instructions.tsx";
import { agentsQuery } from "./-queries.ts";

export const Route = createFileRoute("/_app/configuracoes/agentes")({
	head: () => ({ meta: [{ title: "Agentes de IA · Rito" }] }),
	component: Agents,
});

function Agents() {
	const queryClient = useQueryClient();
	const agents = useQuery(agentsQuery);
	const revoke = useMutation({
		mutationFn: (clientId: string) =>
			unwrap(
				api.DELETE("/identity/agent-connections", {
					params: { query: { clientId } },
				}),
			),
		async onSuccess() {
			await queryClient.invalidateQueries({ queryKey: agentsQuery.queryKey });
			toast.success("Agente desconectado.");
		},
	});

	return (
		<>
			<Card>
				<CardHeader>
					<CardTitle>Agentes conectados</CardTitle>
				</CardHeader>
				<QueryView query={agents}>
					{(items) =>
						items.length === 0 ? (
							<EmptyState
								className="min-h-32"
								title="Nenhum agente conectado"
								description="Para usar o Rito por um chat de IA, siga os passos abaixo."
							/>
						) : (
							<ul className="divide-y">
								{items.map((agent) => (
									<li
										key={agent.clientId}
										className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
									>
										<div>
											<p className="font-medium">{agent.name}</p>
											<p className="text-muted-foreground">
												{agent.scopes.includes("rito:draft")
													? "Consulta e acrescenta rascunhos"
													: "Só consulta"}
												{agent.connectedAt &&
													`, desde ${formatInstant(agent.connectedAt)}`}
											</p>
										</div>
										<ConfirmAction
											trigger={
												<Button
													variant="outline"
													size="sm"
													aria-label={`Desconectar ${agent.name}`}
												>
													Desconectar
												</Button>
											}
											title={`Desconectar ${agent.name}?`}
											description="Ele perde o acesso ao Rito na hora. Para voltar a usar, será preciso conectar de novo."
											confirmLabel="Desconectar"
											destructive
											onConfirm={() => revoke.mutateAsync(agent.clientId)}
										/>
									</li>
								))}
							</ul>
						)
					}
				</QueryView>
			</Card>
			<ConnectInstructions />
			<Card>
				<CardHeader>
					<CardTitle description="Copie, troque os nomes e cole na conversa.">
						O que perguntar
					</CardTitle>
				</CardHeader>
				<AgentExamples />
			</Card>
			<Card>
				<CardHeader>
					<CardTitle description="Vale para qualquer agente, mesmo que ele peça ou diga que fez.">
						O que um agente nunca faz no Rito
					</CardTitle>
				</CardHeader>
				<AgentLimits />
			</Card>
		</>
	);
}
