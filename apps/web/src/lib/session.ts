import {
	queryOptions,
	useMutation,
	useQueryClient,
} from "@tanstack/react-query";
import { getRouteApi, useRouter } from "@tanstack/react-router";
import { api, unwrap } from "./api.ts";
import { authCall, authClient } from "./auth.ts";
import { disablePushOnSignOut } from "./push.ts";

export const meQuery = queryOptions({
	queryKey: ["identity", "me"],
	queryFn: ({ signal }) => unwrap(api.GET("/identity/me", { signal })),
});

const appRoute = getRouteApi("/_app");

/** Pessoa conectada. Só dentro de `_app`, que já garantiu o login e a verificação em duas etapas. */
export function useMe() {
	return appRoute.useRouteContext().me;
}

export function useSignOut() {
	const queryClient = useQueryClient();
	const router = useRouter();
	return useMutation({
		async mutationFn() {
			await disablePushOnSignOut();
			return authCall(authClient.signOut());
		},
		async onSuccess() {
			// Com a sessão antiga na memória, `/entrar` acharia que ainda está conectada.
			queryClient.removeQueries({ queryKey: meQuery.queryKey });
			await router.navigate({ to: "/entrar" });
			// Nada do escritório pode sobrar na memória para a próxima pessoa.
			queryClient.clear();
		},
	});
}
