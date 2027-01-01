import { Notice } from "@rito/ui/components/notice";
import { Copyable } from "./copyable.tsx";

/** A tela, a API e o MCP ficam sempre no mesmo endereço. */
export const agentAddress = () => `${window.location.origin}/mcp`;

/** Passos do site da OpenAI em janeiro de 2027: https://developers.openai.com/api/docs/guides/developer-mode */
export function ConnectChatGpt() {
	return (
		<div className="space-y-4">
			<ol className="list-decimal space-y-3 pl-6">
				<li>
					No computador, abra{" "}
					<a
						href="https://chatgpt.com/plugins"
						target="_blank"
						rel="noreferrer"
						className="text-primary underline underline-offset-4"
					>
						chatgpt.com/plugins
					</a>
					. Pelo aplicativo do celular não dá para conectar.
				</li>
				<li>
					Clique no botão <strong>+</strong> e em{" "}
					<strong>Add custom MCP server</strong> (adicionar servidor MCP).
				</li>
				<li>
					<div className="space-y-2">
						<p>
							Em nome, escreva <strong>Rito</strong>. Em{" "}
							<strong>Server URL</strong>, cole este endereço:
						</p>
						<Copyable text={agentAddress()} />
					</div>
				</li>
				<li>
					Na autenticação, escolha <strong>OAuth</strong>. Se pedir o tipo de
					registro, é <strong>CIMD</strong>. Não precisa preencher código nem
					senha.
				</li>
				<li>
					Marque que entendeu o aviso e clique em{" "}
					<strong>Create as a plugin</strong>.
				</li>
				<li>
					O Rito abre pedindo sua autorização. Confira se o nome mostrado é
					ChatGPT e autorize.
				</li>
				<li>
					Numa conversa nova, digite <strong>@</strong>, escolha{" "}
					<strong>Rito</strong> e pergunte.
				</li>
			</ol>
			<p className="text-muted-foreground">
				Não apareceu o botão? Conectar servidores próprios depende do seu plano
				do ChatGPT. Os nomes também podem mudar.
			</p>
			<Notice title="O que sai do Rito">
				<p>
					O que o agente consulta vai para a empresa dele (no ChatGPT, a
					OpenAI). CPF e CNPJ vão escondidos, e caso sigiloso só aparece se você
					liberar. Nas configurações do ChatGPT, em controle de dados, desligue
					o uso das suas conversas para treinar modelos.
				</p>
			</Notice>
		</div>
	);
}
