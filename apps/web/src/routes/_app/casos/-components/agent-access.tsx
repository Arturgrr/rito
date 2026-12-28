import { Button } from "@rito/ui/components/button";
import { Card, CardHeader, CardTitle } from "@rito/ui/components/card";
import { ConfirmAction } from "@rito/ui/components/confirm-action";
import { EyeIcon, EyeOffIcon } from "lucide-react";
import { api, unwrap } from "@/lib/api.ts";
import { useDecision } from "@/lib/use-decision.ts";
import { type CaseDetail, casesKey } from "../-queries.ts";

/** Quem decide se o ChatGPT (ou outro agente conectado) enxerga o caso é sempre uma pessoa. */
export function AgentAccess({ data }: { data: CaseDetail }) {
	const decide = useDecision(casesKey);
	const visible = data.visibleToAgents;
	const sealed = data.proceedings.some((item) => item.sealed);
	const change = (allowed: boolean) =>
		decide(
			() =>
				unwrap(
					api.PUT("/cases/{id}/agent-access", {
						params: { path: { id: data.id } },
						body: { allowed },
					}),
				),
			allowed
				? "Agentes de IA já podem ver este caso."
				: "Caso escondido dos agentes de IA.",
		);
	const Icon = visible ? EyeIcon : EyeOffIcon;

	return (
		<Card>
			<CardHeader>
				<CardTitle>
					<span className="flex items-center gap-2.5">
						<Icon aria-hidden className="size-6 shrink-0" />
						{visible
							? "O agente de IA pode ver este caso"
							: "O agente de IA não vê este caso"}
					</span>
				</CardTitle>
				{/* A `key` separa as duas perguntas: sem ela, a janela que se fecha vira a pergunta oposta. */}
				{visible ? (
					<ConfirmAction
						key="hide"
						trigger={<Button variant="outline">Esconder do agente</Button>}
						title="Esconder este caso do agente de IA?"
						description="O ChatGPT, ou outro agente conectado, deixa de encontrar o caso, os prazos e os documentos dele. O que ele já leu em conversas anteriores continua nessas conversas."
						confirmLabel="Esconder do agente"
						onConfirm={() => change(false)}
					/>
				) : (
					<ConfirmAction
						key="show"
						trigger={<Button variant="outline">Deixar o agente ver</Button>}
						title="Deixar o agente de IA ver este caso?"
						description={
							<div className="space-y-2">
								{sealed && (
									<p className="text-destructive font-medium">
										Este caso tem processo em segredo de justiça.
									</p>
								)}
								<p>
									Quando você perguntar sobre o caso no ChatGPT, ou em outro
									agente conectado, o conteúdo será enviado para a empresa dona
									desse agente. CPF e CNPJ vão ocultos.
								</p>
							</div>
						}
						confirmLabel="Deixar o agente ver"
						onConfirm={() => change(true)}
					/>
				)}
			</CardHeader>
			<p className="max-w-prose">
				{visible
					? "Quando você pergunta no ChatGPT, ele pode ler o resumo, os andamentos, os prazos, os documentos e as anotações deste caso. Pode acrescentar anotações e rascunhos, sempre marcados como escritos por IA. Não altera nem confirma nada."
					: sealed && data.agentAccess === "default"
						? "O caso tem processo em segredo de justiça, então o Rito esconde tudo do ChatGPT e de outros agentes, até você decidir o contrário."
						: "Para o ChatGPT e outros agentes, é como se este caso não existisse no Rito."}
			</p>
		</Card>
	);
}
