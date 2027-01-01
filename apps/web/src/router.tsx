import { QueryClientProvider } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { getGlobalStartContext } from "@tanstack/react-start";
import {
	RouteError,
	RouteNotFound,
	RoutePending,
} from "./components/route-states.tsx";
import { createQueryClient } from "./lib/query-client.ts";
import { parseSearch, stringifySearch } from "./lib/search.ts";
import { routeTree } from "./routeTree.gen.ts";

export function getRouter() {
	const queryClient = createQueryClient(() => {
		// `_app` confere a sessão de novo e decide para onde ir.
		void router.invalidate();
	});
	const nonce = getGlobalStartContext()?.nonce;
	const router = createRouter({
		routeTree,
		context: { queryClient },
		scrollRestoration: true,
		defaultPreload: "intent",
		defaultPreloadStaleTime: 0,
		parseSearch,
		stringifySearch,
		...(nonce ? { ssr: { nonce } } : {}),
		defaultPendingComponent: RoutePending,
		defaultErrorComponent: RouteError,
		defaultNotFoundComponent: RouteNotFound,
		Wrap: ({ children }) => (
			<QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
		),
	});
	return router;
}

declare module "@tanstack/react-router" {
	interface Register {
		router: ReturnType<typeof getRouter>;
	}
}
