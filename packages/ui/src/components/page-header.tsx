import { cn } from "@rito/ui/lib/utils";
import type * as React from "react";

function PageHeader({
	title,
	description,
	actions,
	className,
}: {
	title: React.ReactNode;
	description?: React.ReactNode;
	actions?: React.ReactNode;
	className?: string;
}) {
	return (
		<header
			data-slot="page-header"
			className={cn(
				"mb-6 flex flex-wrap items-start justify-between gap-x-6 gap-y-4",
				className,
			)}
		>
			<div className="max-w-2xl min-w-0">
				<h1 className="text-2xl leading-tight font-semibold sm:text-3xl">
					{title}
				</h1>
				{description && (
					<p className="text-muted-foreground mt-1.5">{description}</p>
				)}
			</div>
			{actions && <div className="flex flex-wrap gap-3">{actions}</div>}
		</header>
	);
}

export { PageHeader };
