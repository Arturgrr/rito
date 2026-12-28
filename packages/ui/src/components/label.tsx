import { cn } from "@rito/ui/lib/utils";
import type * as React from "react";

/** Só para campo fora de `Field`, que já traz o próprio rótulo. */
function Label({ className, ...props }: React.ComponentProps<"label">) {
	return (
		<label
			data-slot="label"
			className={cn("text-base leading-snug font-medium", className)}
			{...props}
		/>
	);
}

export { Label };
