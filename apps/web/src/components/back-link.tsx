import { cn } from "@rito/ui/lib/utils";
import { createLink } from "@tanstack/react-router";
import { ArrowLeftIcon } from "lucide-react";
import type { ComponentProps } from "react";

/** Volta para a lista de onde a tela veio: `<BackLink to="/clientes">Clientes</BackLink>`. */
export const BackLink = createLink(
	({ className, children, ...props }: ComponentProps<"a">) => (
		<a
			className={cn(
				"text-muted-foreground hover:text-foreground focus-visible:ring-ring/50 mb-2 -ml-1 inline-flex min-h-11 items-center gap-2 rounded-lg px-1 font-medium outline-none focus-visible:ring-3",
				className,
			)}
			{...props}
		>
			<ArrowLeftIcon aria-hidden className="size-5" />
			{children}
		</a>
	),
);
