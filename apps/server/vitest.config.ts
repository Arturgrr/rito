import { defineConfig } from "vitest/config";

export default defineConfig({
	test: {
		// Conferir senha é lento de propósito, e cada teste sobe um banco.
		testTimeout: 30_000,
		hookTimeout: 60_000,
	},
});
