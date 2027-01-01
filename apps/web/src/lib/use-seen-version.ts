import { useState } from "react";

/**
 * Trava a versão que a pessoa leu. As consultas se atualizam sozinhas; sem isto, ela decidiria sobre um
 * texto ou uma data que mudou na tela sem perceber, e a API aceitaria porque recebeu a versão nova.
 */
export function useSeenVersion(current: number) {
	const [seen, setSeen] = useState(current);
	return {
		seen,
		changed: current > seen,
		/** Chame quando a pessoa disser que leu, ou com a versão que a própria ação dela gerou. */
		accept: (version: number = current) => setSeen(version),
	};
}
