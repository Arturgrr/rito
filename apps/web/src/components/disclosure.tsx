import { ChevronRightIcon } from "lucide-react";
import type { ReactNode } from "react";

/** Conteúdo que só interessa a quem for conferir. Nunca esconda aqui um aviso. */
export function Disclosure({
	title,
	children,
}: {
	title: ReactNode;
	children: ReactNode;
}) {
	return (
		<details className="group">
			<summary className="text-primary focus-visible:ring-ring/50 flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-lg font-medium outline-none focus-visible:ring-3 [&::-webkit-details-marker]:hidden">
				<ChevronRightIcon
					aria-hidden
					className="size-5 shrink-0 transition-transform group-open:rotate-90"
				/>
				{title}
			</summary>
			<div className="pt-2">{children}</div>
		</details>
	);
}
