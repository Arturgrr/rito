import { cn } from "@rito/ui/lib/utils";
import type { ReactNode } from "react";
import { formatMoney } from "@/lib/format.ts";

export function Figures({ children }: { children: ReactNode }) {
	return (
		<dl className="grid grid-cols-2 gap-x-6 gap-y-5 lg:grid-cols-4">
			{children}
		</dl>
	);
}

export function Figure({
	label,
	cents,
	hint,
	danger = false,
}: {
	label: string;
	cents: number;
	hint?: string | undefined;
	danger?: boolean;
}) {
	return (
		<div>
			<dt className="text-muted-foreground">{label}</dt>
			<dd
				className={cn(
					"text-xl font-semibold tabular-nums sm:text-2xl",
					danger && "text-destructive",
				)}
			>
				{formatMoney(cents)}
			</dd>
			{hint && <dd className="text-muted-foreground text-sm">{hint}</dd>}
		</div>
	);
}
