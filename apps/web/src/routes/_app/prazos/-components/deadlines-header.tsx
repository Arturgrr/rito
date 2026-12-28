import { PageHeader } from "@rito/ui/components/page-header";
import { tabClass, tabListClass } from "@rito/ui/components/tabs";
import { cn } from "@rito/ui/lib/utils";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

const SECTIONS = [
	{ to: "/prazos", label: "Prazos" },
	{ to: "/prazos/tarefas", label: "Tarefas" },
	{ to: "/prazos/calendarios", label: "Feriados" },
] as const;

export function DeadlinesHeader({ actions }: { actions?: ReactNode }) {
	return (
		<>
			<PageHeader title="Prazos" actions={actions} />
			<nav aria-label="Prazos" className={cn(tabListClass, "mb-6")}>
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
