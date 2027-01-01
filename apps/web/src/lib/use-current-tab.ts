import { useRouterState } from "@tanstack/react-router";
import { useEffect, useRef } from "react";

/** Ponha a `ref` num `<nav>` de abas que rola no celular: a aba atual nunca fica escondida fora da tela. */
export function useCurrentTab() {
	const nav = useRef<HTMLElement>(null);
	const path = useRouterState({ select: ({ location }) => location.pathname });
	useEffect(() => {
		const list = nav.current;
		const tab = [...(list?.querySelectorAll("a") ?? [])].find(
			({ pathname }) => pathname === path,
		);
		if (!list || !tab) return;
		// `scrollIntoView` rolaria a página inteira junto.
		const [outer, inner] = [list, tab].map((element) =>
			element.getBoundingClientRect(),
		);
		if (!outer || !inner) return;
		list.scrollLeft +=
			inner.left - outer.left - (outer.width - inner.width) / 2;
	}, [path]);
	return nav;
}
