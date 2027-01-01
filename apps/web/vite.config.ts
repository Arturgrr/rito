import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { nitro } from "nitro/vite";
import { defineConfig } from "vite";

/** Arquivos estáticos não passam por `src/start.ts`, que põe estes cabeçalhos nas páginas. */
const staticHeaders = {
	"x-content-type-options": "nosniff",
	"referrer-policy": "same-origin",
	"x-frame-options": "DENY",
};

export default defineConfig({
	server: {
		port: 3001,
		strictPort: true,
	},
	resolve: {
		tsconfigPaths: true,
	},
	plugins: [
		tailwindcss(),
		tanstackStart(),
		nitro({
			preset: "node-server",
			routeRules: {
				"/offline.html": { headers: staticHeaders },
				// Uma versão antiga do service worker presa no cache não teria conserto.
				"/sw.js": {
					headers: { ...staticHeaders, "cache-control": "no-cache" },
				},
			},
		}),
		viteReact(),
	],
});
