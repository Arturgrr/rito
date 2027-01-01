import { PageHeader } from "@rito/ui/components/page-header";
import { tabClass, tabListClass } from "@rito/ui/components/tabs";
import { cn } from "@rito/ui/lib/utils";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { useCurrentTab } from "@/lib/use-current-tab.ts";

const SECTIONS = [
	{ to: "/documentos", label: "Documentos" },
	{ to: "/documentos/modelos", label: "Modelos" },
	{ to: "/documentos/arquivos", label: "Arquivos" },
] as const;

/** Cabeçalho das três listas. Quem abre um documento ou modelo sai daqui. */
export function DocumentsHeader({ action }: { action: ReactNode }) {
	const tabs = useCurrentTab();
	return (
		<>
			<PageHeader title="Documentos" actions={action} className="min-h-11" />
			<nav
				aria-label="Documentos"
				ref={tabs}
				className={cn(tabListClass, "mb-6")}
			>
				{SECTIONS.map(({ to, label }) => (
					<Link
						key={to}
						to={to}
						activeOptions={{ exact: true, includeSearch: false }}
						className={cn(
							tabClass,
							"aria-[current=page]:border-primary aria-[current=page]:text-foreground",
						)}
					>
						{label}
					</Link>
				))}
			</nav>
		</>
	);
}
