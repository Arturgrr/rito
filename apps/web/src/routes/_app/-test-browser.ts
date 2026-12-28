import { cleanup } from "@testing-library/react";

/*
 * O que falta no jsdom para abrir as telas de verdade. Importe antes de tudo no teste: o cliente da API guarda
 * `fetch` e `Request` ao ser carregado, e o Node não aceita endereço sem domínio.
 */
const Original = globalThis.Request;
globalThis.Request = class extends Original {
	constructor(input: RequestInfo | URL, init?: RequestInit) {
		super(
			typeof input === "string" ? new URL(input, "http://rito.test") : input,
			init,
		);
	}
};
globalThis.fetch = async (input) =>
	(await import("./casos/-testing.tsx")).answer(new Request(input));

window.scrollTo = () => undefined;
window.matchMedia = (media) =>
	Object.assign(new EventTarget(), {
		media,
		matches: false,
		onchange: null,
		addListener: () => undefined,
		removeListener: () => undefined,
	});

/**
 * Use em `afterEach`. Desmontar com uma janela aberta devolve o foco a um botão que já saiu da página, e no
 * jsdom isso entra em laço infinito dentro do React.
 */
export async function closeScreen(): Promise<void> {
	const { focus } = HTMLElement.prototype;
	HTMLElement.prototype.focus = () => undefined;
	cleanup();
	// A devolução do foco acontece logo depois, em uma microtarefa.
	await new Promise((resolve) => setTimeout(resolve));
	HTMLElement.prototype.focus = focus;
}
