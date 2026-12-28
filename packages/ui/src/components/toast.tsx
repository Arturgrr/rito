import {
	CircleAlertIcon,
	CircleCheckIcon,
	InfoIcon,
	Loader2Icon,
	TriangleAlertIcon,
} from "lucide-react";
import { useTheme } from "next-themes";
import type * as React from "react";
import { useSyncExternalStore } from "react";
import { Toaster as Sonner, toast } from "sonner";

/** O mesmo limite em que o Sonner passa a ocupar a largura toda. */
const PHONE = "(max-width: 600px)";

function usePhone() {
	return useSyncExternalStore(
		(notify) => {
			const query = window.matchMedia(PHONE);
			query.addEventListener("change", notify);
			return () => query.removeEventListener("change", notify);
		},
		() => window.matchMedia(PHONE).matches,
		() => false,
	);
}

/** Avisos passageiros. Montado uma vez na raiz do app; use `toast.success("...")` em qualquer tela. */
function Toaster() {
	const { resolvedTheme } = useTheme();
	const phone = usePhone();
	return (
		<Sonner
			theme={resolvedTheme === "dark" ? "dark" : "light"}
			// No celular, embaixo ficam a barra de navegação e os botões das janelas.
			position={phone ? "top-center" : "bottom-right"}
			mobileOffset={{ top: "4.25rem" }}
			duration={6000}
			containerAriaLabel="Avisos"
			closeButton
			icons={{
				success: <CircleCheckIcon className="text-success size-5" />,
				info: <InfoIcon className="text-info size-5" />,
				warning: <TriangleAlertIcon className="text-warning size-5" />,
				error: <CircleAlertIcon className="text-destructive size-5" />,
				loading: <Loader2Icon className="size-5 animate-spin" />,
			}}
			toastOptions={{
				closeButtonAriaLabel: "Fechar aviso",
				style: { fontSize: "1rem", gap: "0.75rem", paddingRight: "3.5rem" },
				// O padrão é um botão minúsculo para fora do canto, difícil de acertar no celular.
				classNames: {
					closeButton:
						"top-1/2! right-1.5! left-auto! size-10! -translate-y-1/2! transform-none! border-0! bg-transparent! [&_svg]:size-4!",
				},
			}}
			style={
				{
					"--normal-bg": "var(--popover)",
					"--normal-text": "var(--popover-foreground)",
					"--normal-border": "var(--border)",
					"--border-radius": "var(--radius)",
				} as React.CSSProperties
			}
		/>
	);
}

export { Toaster, toast };
