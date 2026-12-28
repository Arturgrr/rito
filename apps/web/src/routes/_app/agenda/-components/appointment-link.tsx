import { getRouteApi, Link } from "@tanstack/react-router";
import type { ComponentProps, ReactNode } from "react";

const route = getRouteApi("/_app/agenda/");

/** Abre o compromisso sem perder a visão e o dia em que a pessoa está. */
export function AppointmentLink({
	id,
	children,
	...props
}: {
	id: string;
	children: ReactNode;
} & Pick<ComponentProps<"a">, "className" | "aria-label" | "title">) {
	const search = route.useSearch();
	return (
		<Link
			to="/agenda"
			search={{ ...search, id }}
			resetScroll={false}
			// O roteador marcaria como "página atual" todos os links da própria tela.
			activeProps={{ "aria-current": undefined }}
			{...props}
		>
			{children}
		</Link>
	);
}
