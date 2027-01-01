import { Field as FieldPrimitive } from "@base-ui/react/field";
import { cn } from "@rito/ui/lib/utils";
import { CircleAlertIcon } from "lucide-react";
import type * as React from "react";

/**
 * Rótulo, dica e erro ligados ao campo de dentro (Input, Select, Combobox, DateField, Textarea).
 * O Base UI faz a ligação para leitor de tela; não é preciso passar `id` nem `aria-*`.
 */
function Field({
	label,
	hint,
	error,
	optional = false,
	className,
	children,
}: {
	label: React.ReactNode;
	hint?: React.ReactNode;
	error?: string | undefined;
	optional?: boolean;
	className?: string;
	children: React.ReactNode;
}) {
	return (
		<FieldPrimitive.Root
			data-slot="field"
			invalid={Boolean(error)}
			className={cn("flex min-w-0 flex-col gap-1.5", className)}
		>
			<FieldPrimitive.Label className="leading-snug font-medium">
				{label}
				{optional && (
					<span className="text-muted-foreground font-normal"> (opcional)</span>
				)}
			</FieldPrimitive.Label>
			{children}
			{hint && (
				<FieldPrimitive.Description className="text-muted-foreground text-sm">
					{hint}
				</FieldPrimitive.Description>
			)}
			<FieldPrimitive.Error
				match={Boolean(error)}
				className="text-destructive flex items-start gap-1.5 text-sm"
			>
				<CircleAlertIcon aria-hidden className="mt-0.5 size-4 shrink-0" />
				{error}
			</FieldPrimitive.Error>
		</FieldPrimitive.Root>
	);
}

export { Field };
