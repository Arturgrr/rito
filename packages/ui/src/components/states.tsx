import { Button } from "@rito/ui/components/button";
import { cn } from "@rito/ui/lib/utils";
import {
	Loader2Icon,
	type LucideIcon,
	RotateCwIcon,
	TriangleAlertIcon,
} from "lucide-react";
import type * as React from "react";

function StateBox({
	className,
	...props
}: React.ComponentProps<"div"> & { className?: string }) {
	return (
		<div
			className={cn(
				"flex min-h-56 flex-col items-center justify-center gap-4 px-4 py-10 text-center",
				className,
			)}
			{...props}
		/>
	);
}

/** Lista vazia de verdade. Falha ao carregar é `ErrorState`: nunca mostre "nada novo" no lugar dela. */
function EmptyState({
	icon: Icon,
	title,
	description,
	action,
	className,
}: {
	icon?: LucideIcon;
	title: string;
	description?: React.ReactNode;
	action?: React.ReactNode;
	className?: string;
}) {
	return (
		<StateBox data-slot="empty-state" className={className}>
			{Icon && <Icon aria-hidden className="text-muted-foreground size-9" />}
			<div className="max-w-md space-y-1">
				<p className="text-lg font-semibold">{title}</p>
				{description && <p className="text-muted-foreground">{description}</p>}
			</div>
			{action}
		</StateBox>
	);
}

function ErrorState({
	title = "Não foi possível carregar",
	message,
	onRetry,
	action,
	className,
}: {
	title?: string;
	message?: string;
	onRetry?: () => void;
	/** Outra saída, quando tentar de novo não resolve. */
	action?: React.ReactNode;
	className?: string;
}) {
	return (
		<StateBox data-slot="error-state" role="alert" className={className}>
			<TriangleAlertIcon aria-hidden className="text-destructive size-9" />
			<div className="max-w-md space-y-1">
				<p className="text-lg font-semibold">{title}</p>
				{message && <p className="text-muted-foreground">{message}</p>}
			</div>
			{action}
			{onRetry && (
				<Button variant="outline" onClick={onRetry}>
					<RotateCwIcon aria-hidden />
					Tentar de novo
				</Button>
			)}
		</StateBox>
	);
}

function LoadingState({
	label = "Carregando…",
	className,
}: {
	label?: string;
	className?: string;
}) {
	return (
		<StateBox data-slot="loading-state" role="status" className={className}>
			<Loader2Icon
				aria-hidden
				className="text-muted-foreground size-7 animate-spin"
			/>
			<p className="text-muted-foreground">{label}</p>
		</StateBox>
	);
}

export { EmptyState, ErrorState, LoadingState };
