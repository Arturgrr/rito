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
globalThis.fetch = (input) => answer(new Request(input));

window.scrollTo = () => undefined;
Element.prototype.scrollIntoView = () => undefined;
window.matchMedia = (media) =>
	Object.assign(new EventTarget(), {
		media,
		matches: false,
		onchange: null,
		addListener: () => undefined,
		removeListener: () => undefined,
	});

/** Respostas da API por `MÉTODO /caminho`. O que faltar vira erro 500, como numa falha de verdade. */
export type Answers = Record<string, unknown>;

const ME = {
	user: {
		id: "01a2ba14-990b-79d3-9333-b6861c1ecf01",
		name: "Ana Exemplo",
		email: "ana@exemplo.test",
	},
	tenant: { id: "01a2ba14-990b-79d3-9333-b6861c1ecf02", name: "Escritório" },
	role: "owner",
	twoFactorEnabled: true,
	emailConfigured: true,
};

let answers: Answers = {};

export function answerWith(responses: Answers) {
	answers = responses;
}

async function answer(request: Request): Promise<Response> {
	const path = new URL(request.url).pathname.replace("/api/v1", "");
	const known: Answers = { "GET /identity/me": ME, ...answers };
	const key = `${request.method} ${path}`;
	if (!(key in known)) {
		return Response.json({ code: "internal", message: key }, { status: 500 });
	}
	const value = known[key];
	const body = typeof value === "function" ? await value(request) : value;
	return body instanceof Response ? body : Response.json(body);
}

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
