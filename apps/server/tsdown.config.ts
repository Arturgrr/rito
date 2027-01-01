import { cp } from "node:fs/promises";
import { defineConfig } from "tsdown";
import { moduleMigrations } from "./src/migrations.ts";

export default defineConfig({
	entry: ["./src/index.ts", "./src/migrate.ts", "./src/recover-access.ts"],
	format: "esm",
	platform: "node",
	outDir: "./dist",
	clean: true,
	deps: { alwaysBundle: (id) => id.startsWith("@rito/") },
	hooks: {
		"build:done": async () => {
			for (const { database, migrationsFolder } of moduleMigrations()) {
				await cp(migrationsFolder, `./dist/migrations/${database.name}`, {
					recursive: true,
				});
			}
		},
	},
});
