import { cn } from "@rito/ui/lib/utils";
import type { ReactNode } from "react";

/** Dados de um cadastro, rótulo em cima e valor embaixo. */
export function Facts({
	children,
	className,
}: {
	children: ReactNode;
	className?: string;
}) {
	return (
		<dl
			className={cn(
				"grid gap-x-8 gap-y-4 sm:grid-cols-2 lg:grid-cols-3",
				className,
			)}
		>
			{children}
		</dl>
	);
}

/** Sem valor mostra "Não informado": some da tela é diferente de faltar no cadastro. */
export function Fact({
	label,
	children,
	className,
}: {
	label: string;
	children: ReactNode;
	className?: string;
}) {
	const empty = children === null || children === undefined || children === "";
	return (
		<div className={cn("min-w-0", className)}>
			<dt className="text-muted-foreground text-sm">{label}</dt>
			<dd
				className={cn(
					"wrap-anywhere whitespace-pre-line",
					empty && "text-muted-foreground",
				)}
			>
				{empty ? "Não informado" : children}
			</dd>
		</div>
	);
}
