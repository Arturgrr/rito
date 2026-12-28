/**
 * Fronteiras do monólito modular. Quebrar uma destas regras quebra o CI.
 * @type {import('dependency-cruiser').IConfiguration}
 */
module.exports = {
	forbidden: [
		{
			name: "modulo-nao-importa-modulo",
			comment:
				"Um módulo só fala com outro por contrato (@rito/contracts), injetado pelo servidor, ou por evento.",
			severity: "error",
			from: { path: "^modules/([^/]+)/" },
			to: { path: "^modules/", pathNot: "^modules/$1/" },
		},
		{
			name: "pacote-nao-conhece-modulo-nem-app",
			severity: "error",
			from: { path: "^packages/" },
			to: { path: "^(modules|apps)/" },
		},
		{
			name: "modulo-nao-conhece-app",
			severity: "error",
			from: { path: "^modules/" },
			to: { path: "^apps/" },
		},
		{
			name: "servidor-so-usa-a-entrada-do-modulo",
			severity: "error",
			from: { path: "^apps/" },
			to: {
				path: "^modules/[^/]+/",
				pathNot: "^modules/[^/]+/src/index\\.ts$",
			},
		},
		{
			name: "web-so-usa-a-api",
			comment: "A tela não toca em banco, módulo nem regra de servidor.",
			severity: "error",
			from: { path: "^apps/web/" },
			to: {
				path: "^(modules|apps/server|packages/(db|auth|contracts|module-kit|mailer))/",
			},
		},
		{
			name: "regra-de-negocio-nao-conhece-http",
			severity: "error",
			from: { path: "^modules/[^/]+/src/core/" },
			to: { path: "^modules/[^/]+/src/http/|node_modules/(@fastify|fastify)" },
		},
		{
			name: "banco-nao-conhece-regra-nem-http",
			severity: "error",
			from: { path: "^modules/[^/]+/src/persistence/" },
			to: { path: "^modules/[^/]+/src/(http|core)/" },
		},
		{
			name: "sem-ciclo",
			severity: "error",
			from: {},
			to: { circular: true, viaOnly: { dependencyTypesNot: ["type-only"] } },
		},
		{
			name: "dependencia-declarada",
			comment:
				"O pnpm só liga o que está no package.json; não resolver é falta de declarar.",
			severity: "error",
			from: {},
			// "@/" é o atalho interno do app web, conferido pelo TypeScript.
			to: { couldNotResolve: true, pathNot: "^@/|routeTree\\.gen" },
		},
	],
	options: {
		doNotFollow: { path: "node_modules" },
		exclude: { path: "(\\.output|/dist/|\\.tanstack|\\.nitro)" },
		tsPreCompilationDeps: true,
		tsConfig: { fileName: "tsconfig.json" },
		enhancedResolveOptions: {
			exportsFields: ["exports"],
			conditionNames: ["import", "node", "default", "types"],
			extensions: [".ts", ".tsx", ".mjs", ".js", ".json"],
		},
	},
};
