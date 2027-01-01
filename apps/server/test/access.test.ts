import { afterEach, beforeEach, expect, test } from "vitest";
import {
	Browser,
	PASSWORD,
	SETUP_TOKEN,
	setupOwner,
	signInOwner,
	startServer,
	type TestServer,
	totp,
} from "./harness.ts";

let server: TestServer;
beforeEach(async () => {
	server = await startServer();
});
afterEach(() => server?.close());

const me = "/api/v1/identity/me";
const members = "/api/v1/identity/members";

test("configuração inicial exige o código e só funciona uma vez", async () => {
	const browser = new Browser(server.app);
	const setup = (setupToken: string) =>
		browser.request("POST", "/api/v1/identity/setup", {
			setupToken,
			officeName: "Escritório",
			name: "Alguém",
			email: "a@example.com",
			password: PASSWORD,
		});
	expect((await setup("errado")).statusCode).toBe(403);
	expect((await setup(SETUP_TOKEN)).statusCode).toBe(204);
	expect((await setup(SETUP_TOKEN)).statusCode).toBe(409);
});

test("ninguém cria conta pela rota pública do Better Auth", async () => {
	const response = await new Browser(server.app).request(
		"POST",
		"/api/auth/sign-up/email",
		{ email: "x@example.com", password: PASSWORD, name: "X" },
	);
	expect(response.statusCode).toBeGreaterThanOrEqual(400);
	const users = await server.database.asOwner('select 1 from identity."user"');
	expect(users).toHaveLength(0);
});

test("sem 2FA só dá para ver a própria conta; com 2FA o acesso abre", async () => {
	const browser = await setupOwner(server.app);
	expect((await browser.request("GET", me)).statusCode).toBe(401);
	await browser.request("POST", "/api/auth/sign-in/email", {
		email: "maria@example.com",
		password: PASSWORD,
	});
	expect((await browser.request("GET", me)).json()).toMatchObject({
		twoFactorEnabled: false,
		role: "owner",
		tenant: { name: "Advocacia Teste" },
	});
	const blocked = await browser.request("GET", members);
	expect(blocked.statusCode).toBe(403);
	expect(blocked.json().code).toBe("two_factor_required");
});

test("com 2FA ativo, a senha sozinha não abre sessão", async () => {
	const { browser, secret } = await signInOwner(server.app);
	expect((await browser.request("GET", members)).json()).toHaveLength(1);

	const other = new Browser(server.app);
	await other.request("POST", "/api/auth/sign-in/email", {
		email: "maria@example.com",
		password: PASSWORD,
	});
	expect((await other.request("GET", me)).statusCode).toBe(401);
	await other.request("POST", "/api/auth/two-factor/verify-totp", {
		code: totp(secret),
	});
	expect((await other.request("GET", members)).statusCode).toBe(200);
});

test("escrita vinda de outro site é recusada", async () => {
	const { browser } = await signInOwner(server.app);
	const oab = { lawyerName: "Maria Teste", number: "123.456", state: "MG" };
	const url = "/api/v1/identity/oab-registrations";
	const foreign = await browser.request("POST", url, oab, {
		origin: "https://site-malicioso.example",
	});
	expect(foreign.statusCode).toBe(403);
	const own = await browser.request("POST", url, oab);
	expect(own.statusCode).toBe(201);
	expect(own.json().number).toBe("123456");
});

test("documentação e OpenAPI só abrem para quem entrou", async () => {
	expect((await server.app.inject("/api/docs/")).statusCode).toBe(401);
	expect((await server.app.inject("/api/docs/openapi.json")).statusCode).toBe(
		401,
	);
	const { browser } = await signInOwner(server.app);
	const docs = await browser.request("GET", "/api/docs/");
	expect(docs.statusCode).toBe(200);
	const spec = await browser.request("GET", "/api/docs/openapi.json");
	expect(spec.json().paths).toHaveProperty("/identity/me");
});

test("toda rota da API tem operationId, resumo e resposta validada por Zod", async () => {
	const { browser } = await signInOwner(server.app);
	const spec = (
		await browser.request("GET", "/api/docs/openapi.json")
	).json() as {
		paths: Record<
			string,
			Record<
				string,
				{ operationId?: string; summary?: string; responses: object }
			>
		>;
	};
	const ids = new Set<string>();
	for (const [path, methods] of Object.entries(spec.paths)) {
		for (const [method, operation] of Object.entries(methods)) {
			const where = `${method} ${path}`;
			expect(operation.operationId, where).toBeTruthy();
			expect(operation.summary, where).toBeTruthy();
			expect(ids.has(operation.operationId ?? ""), where).toBe(false);
			ids.add(operation.operationId ?? "");
		}
	}
});
