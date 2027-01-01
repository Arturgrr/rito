import { createHmac } from "node:crypto";
import { createTestDatabase } from "@rito/db/testing";
import type { FastifyInstance } from "fastify";
import pino from "pino";
import { buildApp } from "../src/app.ts";
import { loadEnv } from "../src/env.ts";
import { moduleMigrations } from "../src/migrations.ts";
import { composeModules, type MountedModule } from "../src/modules.ts";
import { JobRuntime } from "../src/runtime/jobs.ts";

export const PUBLIC_URL = "http://localhost:3001";
export const SETUP_TOKEN = "setup-token-for-tests";
export const PASSWORD = "uma senha bem comprida";

/** Servidor inteiro sobre um banco descartável. */
export async function startServer(
	extra: (input: { jobs: JobRuntime }) => MountedModule[] = () => [],
	{ setupToken }: { setupToken?: string } = {},
) {
	const database = await createTestDatabase(moduleMigrations());
	const env = loadEnv({
		NODE_ENV: "test",
		PUBLIC_URL,
		DATABASE_URL: database.appUrl,
		BETTER_AUTH_SECRET: "test-secret-test-secret-test-secret-test",
		SETUP_TOKEN: setupToken,
	});
	const logger = pino({ level: "silent" });
	const jobs = new JobRuntime({
		databaseUrl: database.appUrl,
		pool: database.pool,
		logger,
	});
	const { identity, mounted } = composeModules({
		env,
		pool: database.pool,
		jobs,
		logger,
	});
	const modules = [...mounted, ...extra({ jobs })];
	const app = (await buildApp({
		publicUrl: PUBLIC_URL,
		identity,
		modules,
		jobs,
		checkReady: async () => {
			await database.pool.query("select 1");
		},
	})) as unknown as FastifyInstance;
	return {
		app,
		database,
		identity,
		jobs,
		modules,
		async close() {
			await app.close();
			await jobs.stop();
			await identity.close();
			await database.close();
		},
	};
}

export type TestServer = Awaited<ReturnType<typeof startServer>>;

let browsers = 0;

/** Navegador mínimo: guarda cookies e manda Origin. */
export class Browser {
	readonly #app: FastifyInstance;
	readonly #cookies = new Map<string, string>();
	/** Um IP por navegador: o limite de tentativas é por IP e vale para o processo todo. */
	readonly #ip = `203.0.113.${(browsers++ % 250) + 1}`;

	constructor(app: FastifyInstance) {
		this.#app = app;
	}

	async request(
		method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
		url: string,
		body?: unknown,
		headers: Record<string, string> = {},
	) {
		const response = await this.#app.inject({
			method,
			url,
			remoteAddress: this.#ip,
			headers: {
				origin: PUBLIC_URL,
				cookie: [...this.#cookies].map(([k, v]) => `${k}=${v}`).join("; "),
				...(body === undefined ? {} : { "content-type": "application/json" }),
				...headers,
			},
			...(body === undefined ? {} : { payload: JSON.stringify(body) }),
		});
		for (const cookie of response.cookies) {
			if (cookie.maxAge === 0) this.#cookies.delete(cookie.name);
			else this.#cookies.set(cookie.name, encodeURIComponent(cookie.value));
		}
		return response;
	}
}

export async function setupOwner(app: FastifyInstance) {
	const browser = new Browser(app);
	await browser.request("POST", "/api/v1/identity/setup", {
		officeName: "Advocacia Teste",
		name: "Maria Teste",
		email: "maria@example.com",
		password: PASSWORD,
	});
	return browser;
}

/** Configura, entra e ativa 2FA. Devolve o navegador já com acesso completo. */
export async function signInOwner(app: FastifyInstance) {
	const browser = await setupOwner(app);
	await browser.request("POST", "/api/auth/sign-in/email", {
		email: "maria@example.com",
		password: PASSWORD,
	});
	const enabled = await browser.request("POST", "/api/auth/two-factor/enable", {
		password: PASSWORD,
	});
	const secret = new URL(enabled.json().totpURI).searchParams.get("secret");
	if (!secret) throw new Error("2FA não devolveu segredo");
	const verified = await browser.request(
		"POST",
		"/api/auth/two-factor/verify-totp",
		{ code: totp(secret) },
	);
	if (verified.statusCode !== 200) throw new Error(verified.body);
	return { browser, secret };
}

export function totp(base32: string, now = Date.now()): string {
	const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
	let bits = "";
	for (const char of base32.replace(/=+$/, "")) {
		bits += alphabet.indexOf(char).toString(2).padStart(5, "0");
	}
	const key = Buffer.from(
		(bits.match(/.{8}/g) ?? []).map((byte) => Number.parseInt(byte, 2)),
	);
	const counter = Buffer.alloc(8);
	counter.writeBigUInt64BE(BigInt(Math.floor(now / 30_000)));
	const digest = createHmac("sha1", key).update(counter).digest();
	const offset = (digest.at(-1) ?? 0) & 0xf;
	const value = digest.readUInt32BE(offset) & 0x7fffffff;
	return String(value % 1_000_000).padStart(6, "0");
}
