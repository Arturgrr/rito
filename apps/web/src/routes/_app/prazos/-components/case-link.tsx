import { Link } from "@tanstack/react-router";

const linkClass = "text-primary underline underline-offset-4";

export function CaseLink({ id, title }: { id: string; title: string | null }) {
	return (
		<Link to="/casos/$id" params={{ id }} className={linkClass}>
			{title ?? "Ver o caso"}
		</Link>
	);
}
