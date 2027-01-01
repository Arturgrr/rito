import { createFileRoute, Outlet } from "@tanstack/react-router";
import { Logo } from "@/components/logo.tsx";

/** Telas fora do sistema: login, senha, verificação e conexão de agente. */
export const Route = createFileRoute("/_acesso")({
	component: AccessLayout,
});

function AccessLayout() {
	return (
		<div className="mx-auto flex min-h-dvh w-full max-w-lg flex-col px-4 py-8 sm:justify-center sm:py-12">
			<Logo className="mb-6 sm:justify-center" />
			<main className="bg-card rounded-xl border p-5 sm:p-8">
				<Outlet />
			</main>
		</div>
	);
}
