import { afterEach, beforeEach, expect, test } from "vitest";
import {
	Browser,
	PASSWORD,
	setupOwner,
	signInOwner,
	startServer,
	type TestServer,
} from "./harness.ts";

let server: TestServer;
beforeEach(async () => {
	server = await startServer();
});
afterEach(() => server?.close());

const signIn = (
	browser: Browser,
	password: string,
	email = "maria@example.com",
	headers: Record<string, string> = {},
) =>
	browser.request(
		"POST",
		"/api/auth/sign-in/email",
		{ email, password },
		headers,
	);
const WRONG = "senha errada mesmo";

test("cinco senhas erradas bloqueiam o endereço por 15 minutos, mesmo com a senha certa depois", async () => {
	await setupOwner(server.app);
	const attacker = new Browser(server.app);
	for (let attempt = 1; attempt <= 5; attempt++) {
		// Trocar o cabeçalho de IP a cada tentativa não engana a contagem.
		const response = await signIn(attacker, WRONG, undefined, {
			"x-forwarded-for": `198.51.100.${attempt}`,
		});
		expect(response.statusCode, `tentativa ${attempt}`).toBe(401);
	}
	const blocked = await signIn(attacker, PASSWORD);
	expect(blocked.statusCode).toBe(429);
	expect(blocked.json().code).toBe("TOO_MANY_WRONG_PASSWORDS");

	// Quem está em outro lugar continua entrando: saber o e-mail dela não serve para trancá-la.
	expect((await signIn(new Browser(server.app), PASSWORD)).statusCode).toBe(
		200,
	);

	const age = (interval: string) =>
		server.database.asOwner(
			`update identity.password_attempts set last_at = now() - interval '${interval}'`,
		);
	await age("14 minutes");
	expect((await signIn(attacker, PASSWORD)).statusCode).toBe(429);
	await age("16 minutes");
	expect((await signIn(attacker, PASSWORD)).statusCode).toBe(200);
});

test("pedido malfeito não recomeça a contagem; senha certa recomeça", async () => {
	await setupOwner(server.app);
	const browser = new Browser(server.app);
	for (let round = 1; round <= 2; round++) {
		for (let attempt = 1; attempt <= 4; attempt++) {
			expect((await signIn(browser, WRONG)).statusCode).toBe(401);
		}
		expect((await signIn(browser, PASSWORD)).statusCode).toBe(200);
	}
	for (let attempt = 1; attempt <= 4; attempt++) await signIn(browser, WRONG);
	await signIn(browser, WRONG, "isto não é e-mail");
	expect((await signIn(browser, PASSWORD)).statusCode).toBe(429);
});

test("tentativas ao mesmo tempo não passam de cinco", async () => {
	await setupOwner(server.app);
	const browser = new Browser(server.app);
	const statuses = await Promise.all(
		Array.from({ length: 12 }, () =>
			signIn(browser, WRONG).then(({ statusCode }) => statusCode),
		),
	);
	expect(statuses.filter((status) => status === 401)).toHaveLength(5);
	expect(statuses.filter((status) => status === 429)).toHaveLength(7);
});

test("numa sessão aberta, a troca de senha também não serve para adivinhar", async () => {
	const { browser } = await signInOwner(server.app);
	const change = (currentPassword: string) =>
		browser.request("POST", "/api/auth/change-password", {
			currentPassword,
			newPassword: "outra senha bem comprida",
		});
	for (let attempt = 1; attempt <= 5; attempt++) {
		expect((await change(WRONG)).statusCode).toBe(400);
	}
	expect((await change(PASSWORD)).statusCode).toBe(429);
});
