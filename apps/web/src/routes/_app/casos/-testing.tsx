// Primeiro de todos: o cliente da API guarda `fetch` e `Request` quando é importado.
import "../-test-browser.ts";

import { Toaster } from "@rito/ui/components/toast";
import { QueryClientProvider } from "@tanstack/react-query";
import {
	createMemoryHistory,
	createRouter,
	RouterProvider,
} from "@tanstack/react-router";
import { render, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect } from "vitest";
import { createQueryClient } from "@/lib/query-client.ts";
import { parseSearch, stringifySearch } from "@/lib/search.ts";
import { routeTree } from "@/routeTree.gen.ts";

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

/** Quem chama é `-test-browser.ts`, no lugar da rede. */
export async function answer(request: Request): Promise<Response> {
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

export const emptyPage = { items: [], page: 1, pageSize: 20, total: 0 };

/** Abre uma tela do Rito de verdade, com as rotas de verdade, e só a API fingida. */
export async function openScreen(path: string, responses: Answers) {
	answers = responses;
	// Um segundo `<html>` dentro da página de teste prende o cálculo de posição dos menus.
	Object.assign(routeTree.options, { shellComponent: Shell });
	const queryClient = createQueryClient(() => undefined);
	const router = createRouter({
		routeTree,
		context: { queryClient },
		parseSearch,
		stringifySearch,
		history: createMemoryHistory({ initialEntries: [path] }),
		Wrap: ({ children }) => (
			<QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
		),
	});
	render(<RouterProvider router={router} />);
	await waitFor(() => expect(router.state.status).toBe("idle"));
	return router;
}

function Shell({ children }: { children: ReactNode }) {
	return (
		<>
			{children}
			<Toaster />
		</>
	);
}
