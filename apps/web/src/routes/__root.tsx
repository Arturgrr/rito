import { Toaster } from "@rito/ui/components/toast";
import type { QueryClient } from "@tanstack/react-query";
import {
	createRootRouteWithContext,
	HeadContent,
	Outlet,
	Scripts,
	useRouter,
} from "@tanstack/react-router";
import { ThemeProvider } from "next-themes";
import { type ReactNode, useEffect } from "react";
import { ConnectionNotice } from "@/components/connection-notice.tsx";
import appCss from "../index.css?url";

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()(
	{
		head: () => ({
			meta: [
				{ charSet: "utf-8" },
				{
					name: "viewport",
					content: "width=device-width, initial-scale=1, viewport-fit=cover",
				},
				{ title: "Rito" },
				{ name: "robots", content: "noindex, nofollow" },
				{ name: "apple-mobile-web-app-title", content: "Rito" },
				// O roteador só mantém uma tag por nome; a cor clara vem do manifesto.
				{
					name: "theme-color",
					media: "(prefers-color-scheme: dark)",
					content: "#11161b",
				},
			],
			links: [
				{ rel: "stylesheet", href: appCss },
				{ rel: "icon", href: "/favicon.svg", type: "image/svg+xml" },
				{ rel: "apple-touch-icon", href: "/apple-touch-icon.png" },
				{ rel: "manifest", href: "/manifest.webmanifest" },
			],
		}),
		shellComponent: RootDocument,
		component: Root,
	},
);

function RootDocument({ children }: { children: ReactNode }) {
	const nonce = useRouter().options.ssr?.nonce;
	return (
		// O tema é aplicado antes da hidratação, por isso a classe difere do servidor.
		<html lang="pt-BR" suppressHydrationWarning>
			<head>
				<HeadContent />
			</head>
			<body>
				<ThemeProvider
					attribute="class"
					defaultTheme="system"
					enableSystem
					disableTransitionOnChange
					{...(nonce ? { nonce } : {})}
				>
					{children}
					<Toaster />
				</ThemeProvider>
				<Scripts />
			</body>
		</html>
	);
}

function Root() {
	useEffect(() => {
		// Só recebe avisos e mostra a página "sem internet"; não guarda dado nenhum.
		if (import.meta.env.PROD && "serviceWorker" in navigator) {
			navigator.serviceWorker.register("/sw.js").catch((error: unknown) => {
				console.warn("service worker not registered", error);
			});
		}
	}, []);
	return (
		<>
			<ConnectionNotice />
			<Outlet />
		</>
	);
}
