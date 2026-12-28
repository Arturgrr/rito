import { Input as InputPrimitive } from "@base-ui/react/input";
import { cn } from "@rito/ui/lib/utils";
import type * as React from "react";

/** Aparência comum dos campos. Quem compõe um campo novo (seleção, data) usa a mesma. */
const controlClass =
	"w-full min-w-0 rounded-lg border border-input bg-card text-base text-foreground outline-none transition-colors placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/40 disabled:cursor-not-allowed disabled:opacity-60 data-disabled:cursor-not-allowed data-disabled:opacity-60 aria-invalid:border-destructive data-invalid:border-destructive aria-invalid:ring-destructive/30";

function Input({
	className,
	...props
}: Omit<InputPrimitive.Props, "className"> & { className?: string }) {
	return (
		<InputPrimitive
			data-slot="input"
			className={cn(controlClass, "h-11 px-3", className)}
			{...props}
		/>
	);
}

export { controlClass, Input };
export type InputProps = React.ComponentProps<typeof Input>;
