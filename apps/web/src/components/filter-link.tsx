import { cn } from "@rito/ui/lib/utils";
import { createLink } from "@tanstack/react-router";
import type { ComponentProps, ReactNode } from "react";

const filterLinkClass =
	"text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:ring-ring/50 aria-[current=true]:border-input aria-[current=true]:bg-card aria-[current=true]:text-foreground flex min-h-11 items-center rounded-lg border border-transparent px-2.5 sm:px-3.5 font-medium outline-none focus-visible:ring-3";

/** Link que troca o filtro da lista. Quem usa diz se é o atual: o roteador não sabe comparar filtros. */
export const FilterLink = createLink(
	({
		current,
		className,
		"aria-current": _fromRouter,
		...props
	}: ComponentProps<"a"> & { current: boolean }) => (
		<a
			aria-current={current ? "true" : undefined}
			className={cn(filterLinkClass, className)}
			{...props}
		/>
	),
);

export function FilterLinks({
	label,
	children,
	className,
}: {
	label: string;
	children: ReactNode;
	className?: string;
}) {
	return (
		<nav aria-label={label} className={cn("flex flex-wrap gap-1", className)}>
			{children}
		</nav>
	);
}
