import { Card, CardHeader, CardTitle } from "@rito/ui/components/card";
import { agentAddress, ConnectChatGpt } from "@/components/connect-chatgpt.tsx";
import { Copyable } from "@/components/copyable.tsx";
import { Disclosure } from "@/components/disclosure.tsx";

export function ConnectInstructions() {
	const address = agentAddress();
	return (
		<Card>
			<CardHeader>
				<CardTitle description="Depois de conectar, você pergunta no chat e ele consulta o Rito.">
					Como conectar o ChatGPT
				</CardTitle>
			</CardHeader>
			<ConnectChatGpt />
			<Disclosure title="Conectar outro agente">
				<div className="space-y-2">
					<p>
						Serve qualquer agente que aceite servidor MCP remoto com OAuth. O
						endereço é o mesmo:
					</p>
					<Copyable text={address} />
					<p>No Codex, pelo terminal, rode os dois comandos:</p>
					<Copyable text={`codex mcp add rito --url ${address}`} />
					<Copyable text="codex mcp login rito" />
				</div>
			</Disclosure>
		</Card>
	);
}
