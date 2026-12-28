import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { AppShell } from "@/components/shell/app-shell.tsx";
import { ApiError } from "@/lib/api.ts";
import { meQuery } from "@/lib/session.ts";

/** Tudo aqui dentro exige login com verificação em duas etapas. */
export const Route = createFileRoute("/_app")({
	async beforeLoad({ context: { queryClient }, location }) {
		const me = await queryClient
			.ensureQueryData(meQuery)
			.catch((error: unknown) => {
				if (error instanceof ApiError && error.status === 401) {
					throw redirect({ to: "/entrar", search: { voltar: location.href } });
				}
				throw error;
			});
		if (!me.twoFactorEnabled) {
			throw redirect({
				to: "/verificacao-em-duas-etapas",
				search: { voltar: location.href },
			});
		}
		return { me };
	},
	component: () => (
		<AppShell>
			<Outlet />
		</AppShell>
	),
});
