import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { ModuleMigration } from "@rito/db/migrate";
import { moduleDatabases } from "./modules.ts";

/** Em produção as migrações são copiadas para `dist/migrations`; em desenvolvimento ficam no módulo. */
export function moduleMigrations(): ModuleMigration[] {
	return moduleDatabases.map((database) => {
		const bundled = fileURLToPath(
			new URL(`./migrations/${database.name}`, import.meta.url),
		);
		const source = fileURLToPath(
			new URL(`../../../modules/${database.name}/migrations`, import.meta.url),
		);
		return {
			database,
			migrationsFolder: existsSync(bundled) ? bundled : source,
		};
	});
}
