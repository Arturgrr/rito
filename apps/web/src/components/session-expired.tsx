import { Notice } from "@rito/ui/components/notice";
import { useSessionExpired } from "@/lib/typed-text.ts";

/** Dentro do formulário, porque uma janela aberta deixaria qualquer outro aviso fora de alcance. */
export function SessionExpired() {
	if (!useSessionExpired()) return null;
	return (
		<Notice tone="warning" title="Sua conexão com o Rito venceu">
			<p>
				O que você digitou continua aqui.{" "}
				<a href="/entrar" target="_blank" rel="noopener" className="underline">
					Entre de novo em outra aba
				</a>{" "}
				e depois volte a esta para salvar.
			</p>
		</Notice>
	);
}
