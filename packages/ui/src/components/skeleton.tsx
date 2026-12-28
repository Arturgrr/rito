import { cn } from "@rito/ui/lib/utils";
import type * as React from "react";

function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
	return (
		<div
			data-slot="skeleton"
			aria-hidden
			className={cn("bg-muted animate-pulse rounded-lg", className)}
			{...props}
		/>
	);
}

export { Skeleton };
