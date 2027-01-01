import { request as httpRequest, type IncomingMessage } from "node:http";
import { request as httpsRequest } from "node:https";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as NodeReadableStream } from "node:stream/web";

/** Valem só para um trecho da conexão (RFC 9110, 7.6.1), mais o que o próprio Node calcula. */
const HOP_BY_HOP = new Set([
	"connection",
	"keep-alive",
	"proxy-authenticate",
	"proxy-authorization",
	"proxy-connection",
	"te",
	"trailer",
	"transfer-encoding",
	"upgrade",
]);

/** Quem chama poderia forjar estes; a API usa `PUBLIC_URL` e a lista de `x-forwarded-for`. */
const NOT_FORWARDED = new Set([
	"host",
	"expect",
	"forwarded",
	"x-forwarded-host",
	"x-forwarded-port",
	"x-forwarded-proto",
	"x-real-ip",
]);

const BODYLESS_STATUS = new Set([204, 205, 304]);

/** Tempo parado antes de a API começar a responder. Depois disso SSE e download ficam livres. */
const IDLE_BEFORE_RESPONSE_MS = 120_000;

export function isApiPath(pathname: string): boolean {
	return (
		pathname.startsWith("/api/") ||
		pathname === "/mcp" ||
		pathname.startsWith("/.well-known/")
	);
}

function connectionTokens(value: string | null | undefined): Set<string> {
	return new Set(
		(value ?? "")
			.split(",")
			.map((token) => token.trim().toLowerCase())
			.filter(Boolean),
	);
}

function requestHeaders(incoming: Headers, peer: string | undefined) {
	const dropped = connectionTokens(incoming.get("connection"));
	const headers: Record<string, string> = {};
	for (const [name, value] of incoming) {
		if (HOP_BY_HOP.has(name) || NOT_FORWARDED.has(name) || dropped.has(name)) {
			continue;
		}
		headers[name] = value;
	}
	// Só acrescenta quem conectou aqui. A API lê da direita para a esquerda e para no primeiro
	// endereço que não é da rede interna, então o que veio forjado à esquerda não vale.
	const address = peer?.replace(/^::ffff:/i, "");
	const chain = [incoming.get("x-forwarded-for"), address].filter(Boolean);
	if (chain.length > 0) headers["x-forwarded-for"] = chain.join(", ");
	return headers;
}

function responseHeaders(message: IncomingMessage): Headers {
	const dropped = connectionTokens(message.headers.connection);
	const headers = new Headers();
	const { rawHeaders } = message;
	// `rawHeaders` mantém cada Set-Cookie separado.
	for (let index = 0; index < rawHeaders.length; index += 2) {
		const name = (rawHeaders[index] ?? "").toLowerCase();
		if (HOP_BY_HOP.has(name) || dropped.has(name)) continue;
		headers.append(name, rawHeaders[index + 1] ?? "");
	}
	return headers;
}

function unavailable(): Response {
	return Response.json(
		{
			code: "external_unavailable",
			message: "O Rito está fora do ar no momento. Tente de novo em instantes.",
			requestId: crypto.randomUUID(),
		},
		{ status: 502, headers: { "cache-control": "no-store" } },
	);
}

/**
 * Repassa o pedido à API sem guardar nada na memória.
 *
 * Usa `node:http` e não `fetch`: o `fetch` do Node troca o `sec-fetch-mode` do navegador (de que
 * o login depende para escolher entre redirecionar e responder JSON) e descomprime a resposta.
 */
export function proxyToApi(
	request: Request,
	options: {
		apiUrl: URL;
		/** Endereço de quem abriu a conexão com este servidor. */
		peer: string | undefined;
	},
): Promise<Response> {
	const { apiUrl, peer } = options;
	const { pathname, search } = new URL(request.url);
	const send = apiUrl.protocol === "https:" ? httpsRequest : httpRequest;

	return new Promise((resolve) => {
		const upstream = send({
			protocol: apiUrl.protocol,
			hostname: apiUrl.hostname.replace(/^\[|\]$/g, ""),
			port: apiUrl.port,
			method: request.method,
			path: `${pathname}${search}`,
			headers: requestHeaders(request.headers, peer),
			signal: request.signal,
		});
		upstream.setTimeout(IDLE_BEFORE_RESPONSE_MS, () =>
			upstream.destroy(new Error("a API não respondeu a tempo")),
		);
		upstream.on("response", (message) => {
			upstream.setTimeout(0);
			const status = message.statusCode ?? 502;
			const hasBody = request.method !== "HEAD" && !BODYLESS_STATUS.has(status);
			if (!hasBody) message.resume();
			resolve(
				new Response(
					hasBody
						? (Readable.toWeb(message) as unknown as ReadableStream<Uint8Array>)
						: null,
					{ status, headers: responseHeaders(message) },
				),
			);
		});
		// Depois da resposta, `resolve` não faz mais nada e a falha aparece no corpo interrompido.
		upstream.on("error", (error) => {
			if (!request.signal.aborted) {
				console.error("api proxy failed", { path: pathname, error });
			}
			resolve(unavailable());
		});
		if (request.body) {
			const body = request.body as unknown as NodeReadableStream<Uint8Array>;
			// O erro já chega pelo evento acima; aqui só evita uma rejeição sem dono.
			pipeline(Readable.fromWeb(body), upstream).catch(() => {});
		} else {
			upstream.end();
		}
	});
}
