import { useEffect } from "react";

const OPEN_WINDOW = "[role='dialog'], [role='alertdialog']";

/**
 * Uma vez, na moldura do Rito. Quando o item em que a pessoa estava some (tarefa concluída, botão que virou
 * outro, janela que fechou sem ter para onde voltar), o navegador joga o foco no começo da página. Isto o
 * leva para a parte da tela que ficou mais perto.
 */
export function useKeepFocus(root: string): void {
	useEffect(() => {
		let path: HTMLElement[] = [];
		let scheduled = false;

		function remember({ target }: FocusEvent) {
			if (!(target instanceof HTMLElement) || !target.closest(root)) return;
			path = [];
			for (
				let element: HTMLElement | null = target;
				element && element !== document.body;
				element = element.parentElement
			) {
				path.push(element);
			}
		}

		function restore() {
			scheduled = false;
			const [last] = path;
			if (
				!last ||
				last.isConnected ||
				document.activeElement !== document.body ||
				document.querySelector(OPEN_WINDOW)
			) {
				return;
			}
			const place = path.find((element) => element.isConnected);
			if (!place) return;
			if (!place.hasAttribute("tabindex")) {
				place.tabIndex = -1;
				place.addEventListener(
					"blur",
					() => place.removeAttribute("tabindex"),
					{ once: true },
				);
			}
			place.focus({ preventScroll: true });
		}

		const observer = new MutationObserver(() => {
			if (scheduled) return;
			scheduled = true;
			// O React e o Base UI ainda podem pôr o foco no lugar certo.
			requestAnimationFrame(restore);
		});
		document.addEventListener("focusin", remember);
		observer.observe(document.body, { childList: true, subtree: true });
		return () => {
			document.removeEventListener("focusin", remember);
			observer.disconnect();
		};
	}, [root]);
}
