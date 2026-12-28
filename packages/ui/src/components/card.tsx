import { cn } from "@rito/ui/lib/utils";
import type * as React from "react";

function Card({ className, ...props }: React.ComponentProps<"section">) {
	return (
		<section
			data-slot="card"
			className={cn(
				"bg-card text-card-foreground flex flex-col gap-5 rounded-xl border p-5 sm:p-6",
				className,
			)}
			{...props}
		/>
	);
}

function CardHeader({ className, ...props }: React.ComponentProps<"div">) {
	return (
		<div
			data-slot="card-header"
			className={cn(
				"flex flex-wrap items-start justify-between gap-x-4 gap-y-3",
				className,
			)}
			{...props}
		/>
	);
}

/** Título do cartão, com uma frase opcional embaixo. Use dentro de `CardHeader`. */
function CardTitle({
	className,
	description,
	children,
	...props
}: React.ComponentProps<"h2"> & { description?: React.ReactNode }) {
	return (
		<div className="min-w-0 flex-1 basis-60">
			<h2
				data-slot="card-title"
				className={cn("text-xl leading-snug font-semibold", className)}
				{...props}
			>
				{children}
			</h2>
			{description && (
				<p className="text-muted-foreground mt-1">{description}</p>
			)}
		</div>
	);
}

function CardFooter({ className, ...props }: React.ComponentProps<"div">) {
	return (
		<div
			data-slot="card-footer"
			className={cn("flex flex-wrap items-center gap-3", className)}
			{...props}
		/>
	);
}

export { Card, CardFooter, CardHeader, CardTitle };
