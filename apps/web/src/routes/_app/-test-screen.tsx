// Primeiro de todos: o cliente da API guarda `fetch` e `Request` quando é importado.
import "./-test-browser.ts";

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
import { type Answers, answerWith } from "./-test-browser.ts";

export const emptyPage = { items: [], page: 1, pageSize: 20, total: 0 };

/** Abre uma tela do Rito de verdade, com as rotas de verdade, e só a API fingida. */
export async function openScreen(path: string, responses: Answers) {
	answerWith(responses);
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
