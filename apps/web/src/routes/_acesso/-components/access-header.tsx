import type { ReactNode } from "react";

export function AccessHeader({
	title,
	children,
}: {
	title: string;
	children?: ReactNode;
}) {
	return (
		<header className="mb-6">
			<h1 className="text-2xl leading-tight font-semibold">{title}</h1>
			{children && <div className="text-muted-foreground mt-2">{children}</div>}
		</header>
	);
}
