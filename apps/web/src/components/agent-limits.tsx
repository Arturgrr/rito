import { XIcon } from "lucide-react";

/** Vem das regras do servidor (AGENTS.md, "Ações críticas"). Mudou lá, mude aqui. */
const NEVER = [
	"Confirmar, cumprir, alterar ou dispensar prazo",
	"Protocolar ou dar ciência no tribunal",
	"Aprovar, alterar ou apagar documento",
	"Lançar, alterar ou cobrar valores no financeiro",
	"Enviar mensagem ou e-mail",
	"Criar, alterar ou apagar cliente, caso ou compromisso",
];

export function AgentLimits() {
	return (
		<ul className="space-y-2">
			{NEVER.map((item) => (
				<li key={item} className="flex gap-2.5">
					<XIcon
						aria-hidden
						className="text-destructive mt-0.5 size-5 shrink-0"
					/>
					{item}
				</li>
			))}
		</ul>
	);
}
