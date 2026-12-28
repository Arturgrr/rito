/** Regras que o dependency-cruiser não vê: dependências declaradas e layout dos módulos. */
import { existsSync, globSync, readFileSync } from "node:fs";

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

if (problems.length > 0) {
	console.error(problems.map((problem) => `✗ ${problem}`).join("\n"));
	process.exit(1);
}
console.log(`✔ ${modules.length} módulos dentro das regras do workspace`);
