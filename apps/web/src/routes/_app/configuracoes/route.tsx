import { PageHeader } from "@rito/ui/components/page-header";
import { tabClass, tabListClass } from "@rito/ui/components/tabs";
import { cn } from "@rito/ui/lib/utils";
import { createFileRoute, Link, Outlet } from "@tanstack/react-router";

export const Route = createFileRoute("/_app/configuracoes")({
	head: () => ({ meta: [{ title: "Configurações · Rito" }] }),
	component: Settings,
});

const SECTIONS = [
	{ to: "/configuracoes/conta", label: "Conta" },
	{ to: "/configuracoes/oabs", label: "OABs" },
	{ to: "/configuracoes/agentes", label: "Agentes de IA" },
] as const;

function Settings() {
	return (
		<>
			<PageHeader title="Configurações" />
			<nav aria-label="Configurações" className={cn(tabListClass, "mb-6")}>
				{SECTIONS.map(({ to, label }) => (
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
