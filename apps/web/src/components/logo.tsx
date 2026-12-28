import { cn } from "@rito/ui/lib/utils";

/** Balança do Rito. O mesmo desenho está nos ícones de `public/`. */
export function LogoMark({ className }: { className?: string }) {
	return (
		<svg
			viewBox="0 0 64 64"
			aria-hidden="true"
			className={cn("size-9 shrink-0", className)}
		>
			<rect width="64" height="64" rx="14" className="fill-primary" />
			<g
				fill="none"
				strokeWidth="3.5"
				strokeLinecap="round"
				strokeLinejoin="round"
				className="stroke-primary-foreground"
			>
				<path d="M32 13v37M21 50h22M15 21h34" />
				<path d="M15 21l-6.5 15h13zM49 21l-6.5 15h13z" />
			</g>
		</svg>
	);
}

export function Logo({ className }: { className?: string }) {
	return (
		<span className={cn("flex items-center gap-2.5", className)}>
			<LogoMark />
			<span className="text-xl font-semibold tracking-tight">Rito</span>
		</span>
	);
}
