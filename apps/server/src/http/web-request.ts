import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";

/** Guarda o corpo como veio: o Better Auth e o MCP leem e validam sozinhos. */
export function keepRawBody(app: FastifyInstance) {
	app.removeAllContentTypeParsers();
	app.addContentTypeParser(
		"*",
		{ parseAs: "buffer", bodyLimit: 1024 * 1024 },
		(_request, body, done) => done(null, body),
	);
}

export function toWebRequest(
	request: FastifyRequest,
	publicUrl: string,
): Request {
	const headers = new Headers();
	for (const [name, value] of Object.entries(request.headers)) {
		if (value === undefined) continue;
		for (const item of Array.isArray(value) ? value : [value]) {
			headers.append(name, item);
		}
	}
	// O IP já foi conferido pelo Fastify; o cabeçalho recebido pode ser forjado.
	headers.set("x-forwarded-for", request.ip);
	const hasBody = request.method !== "GET" && request.method !== "HEAD";
	const body = hasBody && Buffer.isBuffer(request.body) ? request.body : null;
	return new Request(new URL(request.url, publicUrl), {
		method: request.method,
		headers,
		body: body ? new Uint8Array(body) : null,
	});
}

export function sendWebResponse(reply: FastifyReply, response: Response) {
	reply.status(response.status);
	for (const [name, value] of response.headers) {
		if (name !== "set-cookie") reply.header(name, value);
	}
	const cookies = response.headers.getSetCookie();
	if (cookies.length > 0) reply.header("set-cookie", cookies);
	return reply.send(response.body);
}
