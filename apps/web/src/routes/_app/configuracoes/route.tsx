import { PageHeader } from "@rito/ui/components/page-header";
import { tabClass, tabListClass } from "@rito/ui/components/tabs";
import { cn } from "@rito/ui/lib/utils";
import { createFileRoute, Link, Outlet } from "@tanstack/react-router";
import { useMe } from "@/lib/session.ts";
import { useCurrentTab } from "@/lib/use-current-tab.ts";

export const Route = createFileRoute("/_app/configuracoes")({
	head: () => ({ meta: [{ title: "Configurações · Rito" }] }),
	component: Settings,
});

const SECTIONS = [
	{ to: "/configuracoes/conta", label: "Conta" },
	{ to: "/configuracoes/oabs", label: "OABs" },
	{ to: "/configuracoes/avisos", label: "Avisos" },
	{ to: "/configuracoes/agentes", label: "Agentes de IA" },
	{ to: "/configuracoes/historico", label: "Histórico", restricted: true },
	{ to: "/configuracoes/sistema", label: "Funcionamento", restricted: true },
] as const;

function Settings() {
	const { role } = useMe();
	const isAdmin = role === "owner" || role === "admin";
	const tabs = useCurrentTab();
	return (
		<>
			<PageHeader title="Configurações" />
			<nav
				ref={tabs}
				aria-label="Configurações"
				className={cn(tabListClass, "mb-6")}
			>
				{SECTIONS.filter(
					(section) => isAdmin || !("restricted" in section),
				).map(({ to, label }) => (
					<Link
						key={to}
						to={to}
						className={cn(
							tabClass,
							"aria-[current=page]:border-primary aria-[current=page]:text-foreground",
						)}
					>
						{label}
					</Link>
				))}
			</nav>
			<div className="max-w-3xl space-y-6">
				<Outlet />
			</div>
		</>
	);
}
