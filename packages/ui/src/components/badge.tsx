import { cn } from "@rito/ui/lib/utils";
import { cva, type VariantProps } from "class-variance-authority";
import type * as React from "react";

const badgeVariants = cva(
	"inline-flex w-fit shrink-0 items-center gap-1.5 rounded-md px-2 py-0.5 text-sm font-medium whitespace-nowrap [&_svg]:size-4",
	{
		variants: {
			tone: {
				neutral: "bg-secondary text-secondary-foreground",
				info: "bg-info-soft text-info",
				success: "bg-success-soft text-success",
				warning: "bg-warning-soft text-warning",
				danger: "bg-destructive-soft text-destructive",
			},
		},
		defaultVariants: { tone: "neutral" },
	},
);

/** Situação em uma ou duas palavras. A cor só reforça: o texto precisa bastar. */
function Badge({
	className,
	tone,
	...props
}: React.ComponentProps<"span"> & VariantProps<typeof badgeVariants>) {
	return (
		<span
			data-slot="badge"
			className={cn(badgeVariants({ tone }), className)}
			{...props}
		/>
	);
}

export { Badge };
