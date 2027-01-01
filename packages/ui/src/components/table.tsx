import { cn } from "@rito/ui/lib/utils";
import type * as React from "react";

/*
 * No celular cada linha vira um cartão e cada célula mostra o próprio `label`.
 * Os `role` repetem o que a tag já diz porque `display: block` apaga a semântica de tabela.
 */
function Table({ className, ...props }: React.ComponentProps<"table">) {
	return (
		<div className="md:bg-card overflow-x-auto md:rounded-xl md:border">
			<table
				role="table"
				data-slot="table"
				className={cn("w-full max-md:block", className)}
				{...props}
			/>
		</div>
	);
}

function TableHeader({ className, ...props }: React.ComponentProps<"thead">) {
	return (
		<thead
			role="rowgroup"
			className={cn("border-b max-md:sr-only", className)}
			{...props}
		/>
	);
}

function TableBody({ className, ...props }: React.ComponentProps<"tbody">) {
	return (
		<tbody
			role="rowgroup"
			className={cn(
				"max-md:flex max-md:flex-col max-md:gap-3 md:[&>tr:last-child]:border-0",
				className,
			)}
			{...props}
		/>
	);
}

function TableRow({ className, ...props }: React.ComponentProps<"tr">) {
	return (
		<tr
			role="row"
			className={cn(
				"max-md:bg-card border-b max-md:block max-md:rounded-xl max-md:border max-md:p-4",
				className,
			)}
			{...props}
		/>
	);
}

function TableHead({ className, ...props }: React.ComponentProps<"th">) {
	return (
		<th
			role="columnheader"
			scope="col"
			className={cn(
				"text-muted-foreground h-11 px-4 text-left align-middle text-sm font-medium",
				className,
			)}
			{...props}
		/>
	);
}

function TableCell({
	className,
	label,
	children,
	...props
}: React.ComponentProps<"td"> & {
	/** Nome da coluna, mostrado só no celular. Deixe sem para o dado principal da linha. */
	label?: string;
}) {
	return (
		<td
			role="cell"
			className={cn(
				"align-middle max-md:block max-md:py-1 md:px-4 md:py-3",
				className,
			)}
			{...props}
		>
			{label && (
				<span aria-hidden className="text-muted-foreground text-sm md:hidden">
					{label}:{" "}
				</span>
			)}
			{children}
		</td>
	);
}

export { Table, TableBody, TableCell, TableHead, TableHeader, TableRow };
