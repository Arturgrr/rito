import { parseEnv } from "@rito/env";
import { defineConfig, loadEnv } from "vite";
import { fillOffice, officeEnv } from "./src/office.ts";

export default defineConfig(({ mode, command }) => {
	const env = loadEnv(mode, import.meta.dirname, "OFFICE_");
	const office = parseEnv(officeEnv, env);
	if (command === "build" && !env.OFFICE_WHATSAPP) {
		console.warn(
			"OFFICE_WHATSAPP não foi preenchida: a página sai com dados de exemplo.",
		);
	}
	return {
		server: { port: 3002, strictPort: true },
		build: {
			rolldownOptions: { input: ["index.html", "privacidade.html"] },
		},
		plugins: [
			{
				name: "office",
				transformIndexHtml: {
					order: "pre",
					handler: (html) => fillOffice(html, office),
				},
			},
		],
	};
});
