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
			from: { path: "^apps/(web|landing)/" },
			to: {
				path: "^(modules|apps/server|packages/(db|auth|contracts|module-kit|mailer))/",
			},
		},
		{
			name: "controller-e-ferramenta-so-chamam-usecase",
			comment:
				"Controller e ferramenta MCP validam, chamam um usecase e respondem. Nem uma leitura simples vai direto ao repository.",
			severity: "error",
			from: {
				path: "^modules/[^/]+/src/(http|mcp|jobs|events)/",
				pathNot: "\\.test\\.ts$",
			},
			to: {
				path: "^modules/[^/]+/src/(repositories|database|providers)/|^packages/db/|node_modules/drizzle-orm",
			},
		},
		{
			name: "usecase-nao-conhece-entrada",
			severity: "error",
			from: { path: "^modules/[^/]+/src/usecases/", pathNot: "\\.test\\.ts$" },
			to: {
				path: "^modules/[^/]+/src/(http|mcp|jobs|events)/|node_modules/(@fastify|fastify)",
			},
		},
		{
			name: "so-repository-consulta-o-banco",
			comment:
				"Usecase abre a transação e chama o repository; consulta e tabela ficam nele. Tipo da tabela pode ser importado do repository.",
			severity: "error",
			from: {
				path: "^modules/[^/]+/src/(usecases|providers)/",
				pathNot: "\\.test\\.ts$",
			},
			to: { path: "^modules/[^/]+/src/database/|node_modules/drizzle-orm" },
		},
		{
			name: "repository-nao-tem-regra",
			severity: "error",
			from: {
				path: "^modules/[^/]+/src/(repositories|database)/",
				pathNot: "\\.test\\.ts$",
			},
			to: {
				path: "^modules/[^/]+/src/(usecases|http|mcp|jobs|events|providers)/|node_modules/(@fastify|fastify)",
			},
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
