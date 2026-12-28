import { Checkbox as CheckboxPrimitive } from "@base-ui/react/checkbox";
import { cn } from "@rito/ui/lib/utils";
import { CheckIcon } from "lucide-react";
import type * as React from "react";

function Checkbox({ className, ...props }: CheckboxPrimitive.Root.Props) {
	return (
		<CheckboxPrimitive.Root
			data-slot="checkbox"
			className={cn(
				"border-input bg-card focus-visible:ring-ring/50 data-invalid:border-destructive data-checked:border-primary data-checked:bg-primary data-checked:text-primary-foreground relative flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md border outline-none after:absolute after:-inset-2.5 focus-visible:ring-3 data-disabled:cursor-not-allowed data-disabled:opacity-60",
				className,
			)}
			{...props}
		>
			<CheckboxPrimitive.Indicator className="grid place-content-center">
				<CheckIcon className="size-4.5" strokeWidth={3} />
			</CheckboxPrimitive.Indicator>
		</CheckboxPrimitive.Root>
	);
}

/** Caixa com o texto clicável ao lado. */
function CheckboxLabel({
	children,
	className,
	...props
}: CheckboxPrimitive.Root.Props & { children: React.ReactNode }) {
	return (
		<label
			className={cn(
				"flex min-h-11 cursor-pointer items-start gap-3 py-2 leading-normal",
				className,
			)}
		>
			<Checkbox className="mt-0.5" {...props} />
			<span>{children}</span>
		</label>
	);
}

export { Checkbox, CheckboxLabel };
