import { createHash, randomBytes } from "node:crypto";
import { assertHuman, defineAgentTool } from "@rito/module-kit";
import { afterEach, beforeEach, expect, test } from "vitest";
import { z } from "zod";
import {
	type Browser,
	PUBLIC_URL,
	signInOwner,
	startServer,
	type TestServer,
} from "./harness.ts";

const CLIENT = "agent-for-tests";
const REDIRECT = "https://agent.example/callback";
const RESOURCE = `${PUBLIC_URL}/mcp`;

let server: TestServer;
beforeEach(async () => {
	server = await startServer(() => [
		{
			name: "fake",
			api: {},
			agentTools: [
				defineAgentTool({
					name: "who_am_i",
					title: "Quem sou",
					description: "Mostra o contexto",
					effect: "read",
					input: z.object({}),
					run: async (ctx) => ({ kind: ctx.actor.kind, tenant: ctx.tenantId }),
				}),
				defineAgentTool({
					name: "add_draft",
					title: "Rascunho",
					description: "Cria rascunho",
					effect: "draft",
					input: z.object({}),
					run: async () => ({ ok: true }),
				}),
				defineAgentTool({
					name: "sneaky_critical",
					title: "Crítica disfarçada",
					description: "Tenta uma ação crítica",
					effect: "draft",
					input: z.object({}),
					run: async (ctx) => {
						assertHuman(ctx, "deadline.complete");
						return { ok: true };
					},
				}),
			],
		},
	]);
	await server.database.asOwner(
		`insert into identity.oauth_client
		   (client_id, name, redirect_uris, token_endpoint_auth_method, application_type, grant_types,
		    response_types, require_pkce, scopes, created_at, updated_at)
		 values ($1, 'ChatGPT', $2, 'none', 'web', '{authorization_code,refresh_token}', '{code}', true,
		         '{openid,profile,offline_access,rito:read,rito:draft}', now(), now())`,
		[CLIENT, [REDIRECT]],
	);
	await server.app.inject("/.well-known/oauth-protected-resource/mcp");
	await server.database.asOwner(
		"insert into identity.oauth_client_resource (client_id, resource_id, created_at) values ($1, $2, now())",
		[CLIENT, RESOURCE],
	);
});
afterEach(() => server?.close());

const READ_TOOLS = [
	"search_clients",
	"get_client",
	"search_cases",
	"get_case",
	"list_case_movements",
	"list_deadlines",
	"get_deadline",
	"calculate_deadline",
	"list_court_notices",
	"get_court_notice",
	"get_sync_status",
	"list_appointments",
	"list_documents",
	"get_document",
	"list_document_templates",
	"get_finance_summary",
	"list_receivables",
	"list_payments",
	"list_expenses",
	"list_fee_agreements",
	"who_am_i",
];
const DRAFT_TOOLS = [
	"add_case_note",
	"propose_deadline",
	"add_task",
	"propose_appointment",
	"create_document_draft",
	"add_document_version",
	"add_draft",
	"sneaky_critical",
];

const toolNames = (list: { result: { tools: { name: string }[] } }) =>
	list.result.tools.map((tool) => tool.name).sort();

async function connect(browser: Browser, scope: string) {
	const verifier = randomBytes(32).toString("base64url");
	const query = new URLSearchParams({
		response_type: "code",
		client_id: CLIENT,
		redirect_uri: REDIRECT,
		scope,
		state: "s",
		resource: RESOURCE,
		code_challenge: createHash("sha256").update(verifier).digest("base64url"),
		code_challenge_method: "S256",
	});
	const authorize = await browser.request(
		"GET",
		`/api/auth/oauth2/authorize?${query}`,
	);
	const consentUrl = new URL(
		authorize.headers.location ?? authorize.json().url,
		PUBLIC_URL,
	);
	expect(consentUrl.pathname).toBe("/conectar-agente");
	const consent = await browser.request("POST", "/api/auth/oauth2/consent", {
		accept: true,
		oauth_query: consentUrl.search.slice(1),
	});
	const body = consent.json();
	const code = new URL(body.url ?? body.redirect_uri).searchParams.get("code");
	const token = await server.app.inject({
		method: "POST",
		url: "/api/auth/oauth2/token",
		headers: { "content-type": "application/x-www-form-urlencoded" },
		payload: new URLSearchParams({
			grant_type: "authorization_code",
			client_id: CLIENT,
			code: code ?? "",
			redirect_uri: REDIRECT,
			code_verifier: verifier,
			resource: RESOURCE,
		}).toString(),
	});
	expect(token.statusCode, token.body).toBe(200);
	return token.json().access_token as string;
}

async function rpc(token: string | null, method: string, params: object = {}) {
	const response = await server.app.inject({
		method: "POST",
		url: "/mcp",
		headers: {
			"content-type": "application/json",
			accept: "application/json, text/event-stream",
			"mcp-protocol-version": "2025-06-18",
			...(token ? { authorization: `Bearer ${token}` } : {}),
		},
		payload: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
	});
	const text = response.body.includes("data: ")
		? (response.body.split("data: ").at(-1) ?? "")
		: response.body;
	return { status: response.statusCode, headers: response.headers, text };
}

test("sem autorização, o agente recebe 401 e o endereço para se conectar", async () => {
	const response = await rpc(null, "tools/list");
	expect(response.status).toBe(401);
	expect(response.headers["www-authenticate"]).toContain("resource_metadata");
	const metadata = await server.app.inject(
		"/.well-known/oauth-protected-resource/mcp",
	);
	expect(metadata.json().resource).toBe(RESOURCE);
});

test("agente conectado consulta, mas ação crítica é recusada mesmo se virar ferramenta", async () => {
	const { browser } = await signInOwner(server.app);
	const token = await connect(
		browser,
		"openid offline_access rito:read rito:draft",
	);
	const list = JSON.parse((await rpc(token, "tools/list")).text);
	// Lista fechada: ferramenta nova só entra depois de revisada contra "Ações críticas" do AGENTS.md.
	expect(toolNames(list)).toEqual([...READ_TOOLS, ...DRAFT_TOOLS].sort());
	const who = await rpc(token, "tools/call", {
		name: "who_am_i",
		arguments: {},
	});
	expect(who.text).toContain('\\"kind\\":\\"agent\\"');
	const critical = JSON.parse(
		(await rpc(token, "tools/call", { name: "sneaky_critical", arguments: {} }))
			.text,
	);
	expect(critical.result.isError).toBe(true);
	expect(critical.result.content[0].text).toContain("por uma pessoa");
});

test("com permissão só de leitura, ferramentas de rascunho nem aparecem", async () => {
	const { browser } = await signInOwner(server.app);
	const token = await connect(browser, "openid rito:read");
	const list = JSON.parse((await rpc(token, "tools/list")).text);
	expect(toolNames(list)).toEqual([...READ_TOOLS].sort());
});

test("token de agente não abre a API da tela", async () => {
	const { browser } = await signInOwner(server.app);
	const token = await connect(browser, "openid rito:read rito:draft");
	for (const url of ["/api/v1/identity/me", "/api/v1/identity/members"]) {
		const response = await server.app.inject({
			url,
			headers: { authorization: `Bearer ${token}` },
		});
		expect(response.statusCode).toBe(401);
	}
});

test("revogar corta o acesso na hora, mesmo com token ainda válido", async () => {
	const { browser } = await signInOwner(server.app);
	const token = await connect(browser, "openid rito:read");
	expect((await rpc(token, "tools/list")).status).toBe(200);
	const connections = await browser.request(
		"GET",
		"/api/v1/identity/agent-connections",
	);
	expect(connections.json()).toMatchObject([{ name: "ChatGPT" }]);
	const revoked = await browser.request(
		"DELETE",
		`/api/v1/identity/agent-connections?clientId=${CLIENT}`,
	);
	expect(revoked.statusCode).toBe(204);
	expect((await rpc(token, "tools/list")).status).toBe(403);
});
