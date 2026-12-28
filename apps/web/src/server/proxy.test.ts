import {
	createServer,
	type IncomingMessage,
	type RequestListener,
	type Server,
	type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";
import { gzipSync } from "node:zlib";
import { afterEach, expect, test, vi } from "vitest";
import { isApiPath, proxyToApi } from "./proxy.ts";

let server: Server | undefined;
afterEach(() => {
	server?.closeAllConnections();
	server?.close();
	server = undefined;
	vi.restoreAllMocks();
});

async function api(listener: RequestListener): Promise<URL> {
	const created = createServer(listener);
	server = created;
	await new Promise<void>((done) => created.listen(0, "127.0.0.1", done));
	return new URL(`http://127.0.0.1:${(created.address() as AddressInfo).port}`);
}

const send = (
	apiUrl: URL,
	path: string,
	init?: RequestInit & { duplex?: "half" },
	peer: string | undefined = "10.0.0.7",
) =>
	proxyToApi(new Request(`https://rito.example${path}`, init), {
		apiUrl,
		peer,
	});

async function readAll(message: IncomingMessage) {
	const chunks: Buffer[] = [];
	for await (const chunk of message) chunks.push(chunk as Buffer);
	return Buffer.concat(chunks).toString();
}

/** Responde com o que recebeu. */
const echo = async (request: IncomingMessage, response: ServerResponse) => {
	const body = await readAll(request);
	response.setHeader("content-type", "application/json");
	response.end(
		JSON.stringify({
			method: request.method,
			url: request.url,
			headers: request.headers,
			body,
		}),
	);
};

test("só API, MCP e .well-known são repassados", () => {
	for (const path of ["/api/v1/identity/me", "/mcp", "/.well-known/x"]) {
		expect(isApiPath(path)).toBe(true);
	}
	for (const path of ["/", "/api", "/apis", "/mcp-ajuda", "/entrar"]) {
		expect(isApiPath(path)).toBe(false);
	}
});

test("mantém método, caminho, consulta, corpo e cabeçalhos da pessoa", async () => {
	const url = await api(echo);
	const response = await send(url, "/api/v1/x%2Fy?a=1&a=2&b=%20", {
		method: "PATCH",
		body: '{"ok":true}',
		headers: {
			"content-type": "application/json",
			origin: "https://rito.example",
			authorization: "Bearer token",
			cookie: "a=1; b=2",
			"sec-fetch-mode": "navigate",
		},
	});
	const seen = await response.json();
	expect(seen).toMatchObject({
		method: "PATCH",
		url: "/api/v1/x%2Fy?a=1&a=2&b=%20",
		body: '{"ok":true}',
	});
	expect(seen.headers).toMatchObject({
		origin: "https://rito.example",
		authorization: "Bearer token",
		cookie: "a=1; b=2",
		"sec-fetch-mode": "navigate",
		host: url.host,
	});
});

test("acrescenta quem conectou ao fim do X-Forwarded-For e ignora os outros cabeçalhos de proxy", async () => {
	const url = await api(echo);
	const response = await send(
		url,
		"/api/x",
		{
			headers: {
				"x-forwarded-for": "1.2.3.4",
				"x-real-ip": "1.2.3.4",
				forwarded: "for=1.2.3.4",
				"x-forwarded-host": "outro.example",
			},
		},
		"::ffff:10.0.0.7",
	);
	const { headers } = await response.json();
	expect(headers["x-forwarded-for"]).toBe("1.2.3.4, 10.0.0.7");
	for (const name of ["x-real-ip", "forwarded", "x-forwarded-host"]) {
		expect(headers[name]).toBeUndefined();
	}
});

test("remove cabeçalhos que valem só para um trecho da conexão, na ida e na volta", async () => {
	let seen: IncomingMessage["headers"] = {};
	const url = await api((request, response) => {
		seen = request.headers;
		response.writeHead(200, {
			connection: "x-interno",
			"x-interno": "1",
			"keep-alive": "timeout=5",
			"x-fica": "1",
		});
		response.end("ok");
	});
	const response = await send(url, "/api/x", {
		headers: { connection: "x-local", "x-local": "1", te: "trailers" },
	});
	expect(seen["x-local"]).toBeUndefined();
	expect(seen.te).toBeUndefined();
	expect(response.headers.get("x-interno")).toBeNull();
	expect(response.headers.get("keep-alive")).toBeNull();
	expect(response.headers.get("x-fica")).toBe("1");
});

test("cada Set-Cookie chega separado e o redirecionamento não é seguido", async () => {
	const url = await api((_request, response) => {
		response.writeHead(302, {
			location: "https://agent.example/callback?code=1",
			"set-cookie": [
				"a=1; Expires=Wed, 01 Jan 2031 00:00:00 GMT; HttpOnly",
				"b=2; Path=/",
			],
		});
		response.end();
	});
	const response = await send(url, "/api/auth/x");
	expect(response.status).toBe(302);
	expect(response.headers.get("location")).toBe(
		"https://agent.example/callback?code=1",
	);
	expect(response.headers.getSetCookie()).toEqual([
		"a=1; Expires=Wed, 01 Jan 2031 00:00:00 GMT; HttpOnly",
		"b=2; Path=/",
	]);
});

test("resposta 204 e HEAD não têm corpo", async () => {
	const url = await api((request, response) => {
		response.writeHead(request.method === "HEAD" ? 200 : 204);
		response.end();
	});
	expect((await send(url, "/api/x", { method: "DELETE" })).status).toBe(204);
	expect((await send(url, "/api/x", { method: "HEAD" })).body).toBeNull();
});

test("resposta comprimida passa intacta", async () => {
	const zipped = gzipSync("conteúdo");
	const url = await api((_request, response) => {
		response.writeHead(200, {
			"content-encoding": "gzip",
			"content-length": zipped.length,
		});
		response.end(zipped);
	});
	const response = await send(url, "/api/x");
	expect(response.headers.get("content-encoding")).toBe("gzip");
	expect(Buffer.from(await response.arrayBuffer())).toEqual(zipped);
});

test("SSE chega evento por evento, e fechar a tela encerra o pedido na API", async () => {
	let finish = () => {};
	const closed = new Promise<void>((done) => {
		finish = done;
	});
	const url = await api((_request, response) => {
		response.writeHead(200, { "content-type": "text/event-stream" });
		// Nunca termina: se o proxy esperasse o fim, o teste travaria aqui.
		response.write("data: 1\n\n");
		response.on("close", finish);
	});
	const response = await send(url, "/mcp");
	const reader = response.body?.getReader();
	const first = await reader?.read();
	expect(new TextDecoder().decode(first?.value)).toBe("data: 1\n\n");
	await reader?.cancel();
	await closed;
});

test("envio de arquivo é repassado aos pedaços, sem esperar o fim", async () => {
	let firstChunkArrived = () => {};
	const arrived = new Promise<void>((done) => {
		firstChunkArrived = done;
	});
	const url = await api(async (request, response) => {
		request.once("data", firstChunkArrived);
		response.end(String((await readAll(request)).length));
	});
	const body = new ReadableStream<Uint8Array>({
		async start(controller) {
			controller.enqueue(new Uint8Array(1000));
			await arrived;
			controller.enqueue(new Uint8Array(500));
			controller.close();
		},
	});
	const response = await send(url, "/api/x", {
		method: "POST",
		body,
		duplex: "half",
	});
	expect(await response.text()).toBe("1500");
});

test("com a API fora do ar, responde 502 no formato de erro da API", async () => {
	const log = vi.spyOn(console, "error").mockImplementation(() => {});
	const url = await api(() => {});
	await new Promise((done) => server?.close(done));
	const response = await send(url, "/api/v1/x?cliente=Maria");
	expect(response.status).toBe(502);
	expect(await response.json()).toEqual({
		code: "external_unavailable",
		message: expect.any(String),
		requestId: expect.any(String),
	});
	// A consulta pode ter nome de cliente.
	expect(JSON.stringify(log.mock.calls)).not.toContain("Maria");
});
