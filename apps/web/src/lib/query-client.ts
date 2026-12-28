import { toast } from "@rito/ui/components/toast";
import { MutationCache, QueryCache, QueryClient } from "@tanstack/react-query";
import { ApiError, errorMessage } from "./api.ts";
import { meQuery } from "./session.ts";
import { holdTypedText } from "./typed-text.ts";

declare module "@tanstack/react-query" {
	interface Register {
		mutationMeta: {
			/** A própria tela mostra o erro; não abre o aviso flutuante. */
			inlineError?: boolean;
		};
	}
}

const LOST_ACCESS = new Set(["unauthenticated", "two_factor_required"]);

/** `onLostAccess` leva ao login ou à ativação das duas etapas. */
export function createQueryClient(onLostAccess: () => void): QueryClient {
	const queryClient: QueryClient = new QueryClient({
		queryCache: new QueryCache({
			onError(error, query) {
				// Se foi a própria consulta de sessão, quem trata é a rota `_app`.
				if (query.queryKey === meQuery.queryKey) return;
				checkAccess(error);
			},
		}),
		mutationCache: new MutationCache({
			onError(error, _variables, _result, mutation) {
				if (checkAccess(error) || mutation.meta?.inlineError) return;
				toast.error(errorMessage(error));
			},
		}),
		defaultOptions: {
			queries: {
				staleTime: 30_000,
				// Erro do pedido (4xx) não muda repetindo; queda de rede ou do servidor, sim.
				retry: (failures, error) =>
					failures < 2 &&
					!(
						error instanceof ApiError &&
						error.status >= 400 &&
						error.status < 500
					),
			},
			// Sem internet, falha na hora com aviso em vez de ficar esperando calado.
			mutations: { networkMode: "always" },
		},
	});

	function checkAccess(error: unknown): boolean {
		if (!(error instanceof ApiError) || !LOST_ACCESS.has(error.code)) {
			return false;
		}
		if (error.code === "unauthenticated" && holdTypedText()) return true;
		queryClient.removeQueries({ queryKey: meQuery.queryKey });
		onLostAccess();
		return true;
	}

	return queryClient;
}
