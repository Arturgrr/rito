import { Notice } from "@rito/ui/components/notice";
import { useEffect, useRef } from "react";
import { useSessionExpired } from "@/lib/typed-text.ts";

/** Dentro do formulário, porque uma janela aberta deixaria qualquer outro aviso fora de alcance. */
export function SessionExpired() {
	const expired = useSessionExpired();
	const element = useRef<HTMLDivElement>(null);
	// É o único aviso da falha, e o botão de salvar costuma estar longe daqui.
	useEffect(() => {
		if (expired) element.current?.scrollIntoView({ block: "nearest" });
	}, [expired]);
	if (!expired) return null;
	return (
		<div ref={element} role="alert" className="scroll-m-4">
			<Notice tone="warning" title="Sua conexão com o Rito venceu">
				<p>
					O que você digitou continua aqui.{" "}
					<a
						href="/entrar"
						target="_blank"
						rel="noopener"
						className="underline"
					>
						Entre de novo em outra aba
					</a>{" "}
					e depois volte a esta para salvar.
				</p>
			</Notice>
		</div>
	);
}
