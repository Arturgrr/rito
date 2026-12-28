import { afterEach, beforeEach, expect, test } from "vitest";
import {
	Browser,
	PASSWORD,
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
const credentials = { email: "maria@example.com", password: PASSWORD };

async function connectAgent() {
	await server.database.asOwner(`
		insert into identity.oauth_client (id, client_id, name, redirect_uris)
		values (gen_random_uuid(), 'agente', 'Agente', '{}')`);
	await server.database.asOwner(`
		insert into identity.oauth_consent (id, client_id, user_id, scopes, created_at, updated_at)
		select gen_random_uuid(), 'agente', id, '{rito:read}', now(), now() from identity."user"`);
}
const connections = () =>
	server.database.asOwner("select 1 from identity.oauth_consent");

test("rotas do Better Auth que o Rito não usa ficam fechadas, com ou sem 2FA", async () => {
	const { browser } = await signInOwner(server.app);
	for (const path of [
		"/organization/delete",
		"/organization/update",
		"/organization/invite-member",
		"/organization/update-member-role",
		"/two-factor/disable",
		"/two-factor/get-totp-uri",
		"/oauth2/create-client",
		"/oauth2/register",
		"/update-user",
		"/delete-user",
		"/change-email",
		"/get-session/../organization/delete",
		"/%6Frganization/delete",
	]) {
		const response = await browser.request("POST", `/api/auth${path}`, {});
		expect(response.statusCode, path).toBe(404);
	}
	expect((await browser.request("GET", members)).statusCode).toBe(200);
});

test("ativar 2FA derruba quem entrou antes só com a senha, e os agentes dele", async () => {
	const intruder = new Browser(server.app);
	const owner = await setupOwner(server.app);
	await intruder.request("POST", "/api/auth/sign-in/email", credentials);
	expect((await intruder.request("GET", me)).statusCode).toBe(200);
	await connectAgent();

	await owner.request("POST", "/api/auth/sign-in/email", credentials);
	const enabled = await owner.request("POST", "/api/auth/two-factor/enable", {
		password: PASSWORD,
	});
	const secret =
		new URL(enabled.json().totpURI).searchParams.get("secret") ?? "";
	await owner.request("POST", "/api/auth/two-factor/verify-totp", {
		code: totp(secret),
	});

	expect((await owner.request("GET", members)).statusCode).toBe(200);
	expect((await intruder.request("GET", me)).statusCode).toBe(401);
	expect(await connections()).toHaveLength(0);
});

test("sem 2FA não dá para autorizar um agente", async () => {
	const browser = await setupOwner(server.app);
	await browser.request("POST", "/api/auth/sign-in/email", credentials);
	const response = await browser.request("POST", "/api/auth/oauth2/consent", {
		accept: true,
		oauth_query: "client_id=agente",
	});
	expect(response.statusCode).toBe(403);
});

test("trocar a senha desconecta os agentes; senha atual errada não mexe em nada", async () => {
	const { browser } = await signInOwner(server.app);
	await connectAgent();
	const change = (currentPassword: string) =>
		browser.request("POST", "/api/auth/change-password", {
			currentPassword,
			newPassword: "outra senha bem comprida",
			revokeOtherSessions: true,
		});
	expect((await change("senha errada mesmo")).statusCode).toBe(400);
	expect(await connections()).toHaveLength(1);
	expect((await change(PASSWORD)).statusCode).toBe(200);
	expect(await connections()).toHaveLength(0);
	expect((await browser.request("GET", members)).statusCode).toBe(200);
});

test("quem entrou só com a senha enquanto o 2FA era ligado não abre nada", async () => {
	const racer = await setupOwner(server.app);
	await racer.request("POST", "/api/auth/sign-in/email", credentials);
	await server.database.asOwner(
		'update identity."user" set two_factor_enabled = true',
	);
	expect((await racer.request("GET", me)).statusCode).toBe(401);
	expect((await racer.request("GET", members)).statusCode).toBe(401);
	for (const [path, body] of [
		["/two-factor/enable", { password: PASSWORD }],
		[
			"/change-password",
			{ currentPassword: PASSWORD, newPassword: "nova senha comprida" },
		],
		["/revoke-other-sessions", {}],
	] as const) {
		const response = await racer.request("POST", `/api/auth${path}`, body);
		expect(response.statusCode, path).toBe(401);
	}
});

test("aparelho de confiança entra só com a senha; outro aparelho, não", async () => {
	const { browser, secret } = await signInOwner(server.app);
	const signIn = (target: Browser) =>
		target.request("POST", "/api/auth/sign-in/email", credentials);
	await browser.request("POST", "/api/auth/sign-out", {});
	await signIn(browser);
	await browser.request("POST", "/api/auth/two-factor/verify-totp", {
		code: totp(secret),
		trustDevice: true,
	});
	await browser.request("POST", "/api/auth/sign-out", {});
	await signIn(browser);
	expect((await browser.request("GET", members)).statusCode).toBe(200);
	const other = new Browser(server.app);
	await signIn(other);
	expect((await other.request("GET", members)).statusCode).toBe(401);
});

test("token de uma conexão desfeita não volta a valer quando o agente é conectado de novo", async () => {
	await signInOwner(server.app);
	await connectAgent();
	const [user] = await server.database.asOwner<{ id: string }>(
		'select id from identity."user"',
	);
	const contextAt = (issuedAt: number) =>
		server.identity.agentContext({
			userId: user?.id ?? "",
			clientId: "agente",
			requestId: "r",
			issuedAt,
		});
	const now = Math.floor(Date.now() / 1000);
	expect(await contextAt(now - 60)).toBeNull();
	expect(await contextAt(now + 1)).not.toBeNull();
});

test("recuperar o acesso pelo servidor troca a senha, tira o 2FA e derruba o resto", async () => {
	const { browser } = await signInOwner(server.app);
	await connectAgent();
	await server.database.asOwner(
		`insert into identity.verification (identifier, value, expires_at, created_at, updated_at)
		 select 'reset-password:antigo', id, now() + interval '1 hour', now(), now() from identity."user"`,
	);
	await server.identity.recoverAccess(
		"Maria@example.com",
		"senha provisoria longa",
	);
	expect((await browser.request("GET", me)).statusCode).toBe(401);
	expect(await connections()).toHaveLength(0);
	expect(
		await server.database.asOwner("select 1 from identity.verification"),
	).toHaveLength(0);
	expect(await server.database.pendingEvents("identity")).toHaveLength(1);

	const again = new Browser(server.app);
	await again.request("POST", "/api/auth/sign-in/email", {
		email: "maria@example.com",
		password: "senha provisoria longa",
	});
	expect((await again.request("GET", me)).statusCode).toBe(200);
	expect((await again.request("GET", members)).json().code).toBe(
		"two_factor_required",
	);
	await expect(
		server.identity.recoverAccess("ninguem@example.com", "x".repeat(20)),
	).rejects.toThrow();
});
