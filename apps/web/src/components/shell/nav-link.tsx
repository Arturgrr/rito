import { cn } from "@rito/ui/lib/utils";
import { Link } from "@tanstack/react-router";
import type { NavigationItem } from "./navigation.ts";

export function NavLink({
	item: { to, label, icon: Icon },
	className,
	onClick,
}: {
	item: NavigationItem;
	className?: string;
	onClick?: () => void;
}) {
	return (
		<Link
			to={to}
			{...(onClick ? { onClick } : {})}
			className={cn(
				"hover:bg-accent focus-visible:ring-ring/50 aria-[current=page]:bg-accent aria-[current=page]:text-accent-foreground flex min-h-11 items-center gap-3 rounded-lg px-3 outline-none focus-visible:ring-3 aria-[current=page]:font-semibold",
				className,
			)}
		>
			<Icon aria-hidden className="size-5 shrink-0" />
			{label}
		</Link>
	);
}
