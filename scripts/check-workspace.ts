/** Regras que o dependency-cruiser não vê: dependências declaradas e layout dos módulos. */
import { existsSync, globSync, readdirSync, readFileSync } from "node:fs";

const problems: string[] = [];
const modules = globSync("modules/*/package.json").map((path) => ({
	path,
	folder: path.split("/")[1] ?? "",
	manifest: JSON.parse(readFileSync(path, "utf8")),
}));
const moduleNames = new Set(modules.map(({ manifest }) => manifest.name));

for (const { path, folder, manifest } of modules) {
	if (manifest.name !== `@rito/${folder}`) {
		problems.push(`${path}: o nome deve ser @rito/${folder}`);
	}
	if (Object.keys(manifest.exports ?? {}).join() !== ".") {
		problems.push(`${path}: um módulo só exporta "."`);
	}
	for (const name of Object.keys({
		...manifest.dependencies,
		...manifest.devDependencies,
	})) {
		if (moduleNames.has(name)) {
			problems.push(`${path}: não pode depender de ${name}`);
		}
	}
	const config = `modules/${folder}/drizzle.config.ts`;
	if (
		!existsSync(config) ||
		!readFileSync(config, "utf8").includes(`schemaFilter: ["${folder}"]`)
	) {
		problems.push(`${config}: o schema do banco deve ser "${folder}"`);
	}
	for (const file of globSync(
		`modules/${folder}/{src,migrations}/**/*.{ts,sql}`,
	)) {
		const text = readFileSync(file, "utf8");
		for (const other of modules) {
			if (other.folder === folder) continue;
			const quoted = `"${other.folder}".`;
			if (file.endsWith(".sql") && text.includes(quoted)) {
				problems.push(`${file}: usa o schema ${other.folder}`);
			}
			if (text.includes(`pgSchema("${other.folder}")`)) {
				problems.push(`${file}: abre o schema ${other.folder}`);
			}
		}
	}
}

/** Pastas de `src` de um módulo. Assunto novo é uma subpasta de `usecases` e `http/controllers`, não uma pasta aqui. */
const FOLDERS = new Set([
	"database",
	"events",
	"http",
	"jobs",
	"mcp",
	"providers",
	"repositories",
	"testing",
	"usecases",
]);
const NAMED: readonly [glob: string, suffix: string, perFile: RegExp][] = [
	["http/controllers/**/*.ts", "-controller.ts", /operationId: "/g],
	["mcp/tools/*.ts", "-tool.ts", /defineAgentTool\(/g],
	["repositories/*.ts", "-repository.ts", /^export class \w+Repository /gm],
	["providers/**/*.ts", "-provider.ts", /^/g],
];
for (const { folder } of modules) {
	const src = `modules/${folder}/src`;
	for (const entry of readdirSync(src, { withFileTypes: true })) {
		if (
			entry.isDirectory() ? !FOLDERS.has(entry.name) : entry.name !== "index.ts"
		) {
			problems.push(
				`${src}/${entry.name}: fora do layout de módulo (AGENTS.md)`,
			);
		}
	}
	for (const [glob, suffix, perFile] of NAMED) {
		for (const file of globSync(`${src}/${glob}`)) {
			if (file.endsWith(".test.ts")) continue;
			if (!file.endsWith(suffix)) {
				problems.push(`${file}: o nome termina em ${suffix}`);
			} else if (readFileSync(file, "utf8").match(perFile)?.length !== 1) {
				problems.push(`${file}: é um só por arquivo`);
			}
		}
	}
	for (const file of globSync(`${src}/usecases/**/*.ts`)) {
		const classes = readFileSync(file, "utf8").match(
			/^export class \w+UseCase /gm,
		);
		if (file.endsWith("-usecase.ts") !== (classes?.length === 1)) {
			problems.push(
				`${file}: um usecase por arquivo, com nome terminado em -usecase.ts`,
			);
		}
	}
}

for (const file of globSync(
	"{apps,modules,packages}/*/{src,test}/**/*.test.{ts,tsx}",
)) {
	if (
		/from "(node:test|node:assert.*|bun:test|@jest\/.*)"/.test(
			readFileSync(file, "utf8"),
		)
	) {
		problems.push(`${file}: teste usa só o Vitest`);
	}
}

if (problems.length > 0) {
	console.error(problems.map((problem) => `✗ ${problem}`).join("\n"));
	process.exit(1);
}
console.log(`✔ ${modules.length} módulos dentro das regras do workspace`);
