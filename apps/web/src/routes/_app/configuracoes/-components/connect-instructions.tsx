import { Card, CardHeader, CardTitle } from "@rito/ui/components/card";
import { CopyButton } from "@rito/ui/components/copy-button";
import { Disclosure } from "@/components/disclosure.tsx";

export function ConnectInstructions() {
	// A tela, a API e o MCP ficam sempre no mesmo endereço.
	const address = `${window.location.origin}/mcp`;
	return (
		<Card>
			<CardHeader>
				<CardTitle description="Depois de conectar, você pergunta no chat e ele consulta o Rito.">
					Como conectar um agente
				</CardTitle>
			</CardHeader>
			<div className="space-y-2">
				<p className="font-medium">Endereço do Rito para agentes</p>
				<Copyable text={address} />
			</div>
			<div className="space-y-2">
				<h3 className="text-lg font-semibold">Conectar o ChatGPT</h3>
				<ol className="list-decimal space-y-2 pl-6">
					<li>
						Nas configurações do ChatGPT, procure a parte de aplicativos ou
						conectores e escolha criar um novo.
					</li>
					<li>Dê o nome “Rito” e cole o endereço acima.</li>
					<li>
						O ChatGPT abre esta página para você entrar e autorizar. Confira se
						o nome mostrado é o dele.
					</li>
				</ol>
				<p className="text-muted-foreground">
					Os nomes dos menus mudam de tempos em tempos, e criar conectores pode
					depender do seu plano.
				</p>
			</div>
			<Disclosure title="Conectar o Codex, para quem usa o terminal">
				<div className="space-y-2">
					<p>Rode os dois comandos e autorize na página que abrir:</p>
					<Copyable text={`codex mcp add rito --url ${address}`} />
					<Copyable text="codex mcp login rito" />
				</div>
			</Disclosure>
		</Card>
	);
}

function Copyable({ text }: { text: string }) {
	return (
		<div className="bg-muted flex flex-wrap items-center gap-3 rounded-lg p-3">
			<code className="min-w-0 flex-1 basis-56 wrap-anywhere">{text}</code>
			<CopyButton text={text} size="sm" />
		</div>
	);
}
