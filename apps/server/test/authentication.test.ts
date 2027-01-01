import { subscribe, unsubscribe } from "node:diagnostics_channel";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, expect, test } from "vitest";
import {
	Browser,
	PASSWORD,
	setupOwner,
	startServer,
	type TestServer,
} from "./harness.ts";

/**
 * Percorre o que o Fastify registrou de verdade, não uma lista escrita à mão: rota nova entra sozinha aqui, e
 * só fica aberta se alguém a puser em `OPEN`.
 */
const OPEN = new Set([
	"GET /health/live",
	"GET /health/ready",
	"GET /api/v1/identity/setup",
	"POST /api/v1/identity/setup",
	// Só as rotas de `auth-paths.ts`; as que mexem na conta são conferidas abaixo.
	"GET /api/auth/*",
	"POST /api/auth/*",
	// Endereços que um agente lê para saber como pedir autorização.
	"GET /.well-known/*",
]);
/** Abrem com a senha, antes da segunda etapa. */
const PASSWORD_ONLY = new Set(["GET /api/v1/identity/me"]);

type Method = Parameters<Browser["request"]>[0];
interface Route {
	name: string;
	method: Method;
	url: string;
}

const routes: Route[] = [];
let server: TestServer;

beforeAll(async () => {
	const watch = (message: unknown) => {
		const { fastify } = message as { fastify: FastifyInstance };
		fastify.addHook("onRoute", ({ method, url }) => {
			for (const verb of [method].flat()) {
				// O Fastify cria HEAD e OPTIONS sozinho, com as mesmas travas do GET.
				if (verb === "HEAD" || verb === "OPTIONS") continue;
				routes.push({
					name: `${verb} ${url}`,
					method: verb as Method,
					url: url.replace(/:\w+/g, "01a2ba14-990b-79d3-9333-b6861c1ecf01"),
				});
			}
		});
	};
	subscribe("fastify.initialization", watch);
	server = await startServer();
	unsubscribe("fastify.initialization", watch);
});
afterAll(() => server?.close());

const guarded = () => routes.filter(({ name }) => !OPEN.has(name));

async function answers(list: readonly Route[], browser: Browser) {
	const found: Record<string, string> = {};
	for (const { name, method, url } of list) {
		const response = await browser.request(method, url);
		const code = response.headers["content-type"]?.includes("json")
			? response.json().code
			: undefined;
		found[name] = `${response.statusCode} ${code ?? ""}`.trim();
	}
	return found;
}

const all = (list: readonly Route[], answer: string) =>
	Object.fromEntries(list.map(({ name }) => [name, answer]));

test("sem entrar, toda rota responde 401, menos as abertas de propósito", async () => {
	const names = routes.map(({ name }) => name);
	expect(names).toEqual(expect.arrayContaining([...OPEN]));
	expect(names.length).toBeGreaterThan(100);

	const api = guarded().filter(({ url }) => url !== "/mcp");
	const stranger = new Browser(server.app);
	expect(await answers(api, stranger)).toEqual(all(api, "401 unauthenticated"));
	const mcp = guarded().filter(({ url }) => url === "/mcp");
	expect(mcp.map(({ method }) => method).sort()).toEqual([
		"DELETE",
		"GET",
		"POST",
	]);
	for (const { method, url } of mcp) {
		const response = await stranger.request(method, url);
		expect(response.statusCode, method).toBe(401);
	}
});

test("só com a senha, nada do escritório abre; e a sessão da tela não abre o MCP", async () => {
	const browser = await setupOwner(server.app);
	await browser.request("POST", "/api/auth/sign-in/email", {
		email: "maria@example.com",
		password: PASSWORD,
	});
	const api = guarded().filter(
		({ name, url }) => url !== "/mcp" && !PASSWORD_ONLY.has(name),
	);
	expect(await answers(api, browser)).toEqual(
		all(api, "403 two_factor_required"),
	);
	expect((await browser.request("POST", "/mcp", {})).statusCode).toBe(401);
});

test("sem entrar, as rotas de conta que mexem em senha, sessão ou agente recusam", async () => {
	const stranger = new Browser(server.app);
	for (const [method, path, body] of [
		["GET", "/list-sessions", undefined],
		["POST", "/revoke-session", { token: "x" }],
		["POST", "/revoke-other-sessions", {}],
		[
			"POST",
			"/change-password",
			{ currentPassword: PASSWORD, newPassword: "outra senha comprida" },
		],
		["POST", "/two-factor/enable", { password: PASSWORD }],
		["POST", "/two-factor/generate-backup-codes", { password: PASSWORD }],
		["POST", "/two-factor/verify-totp", { code: "123456" }],
		["POST", "/oauth2/consent", { accept: true, oauth_query: "client_id=x" }],
	] as const) {
		const response = await stranger.request(method, `/api/auth${path}`, body);
		expect([400, 401, 403], `${path}: ${response.body}`).toContain(
			response.statusCode,
		);
	}
	const session = await stranger.request("GET", "/api/auth/get-session");
	expect(session.json()).toBeNull();
});
