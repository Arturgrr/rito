import { afterEach, expect, test, vi } from "vitest";
import { ApiError, createApiClient, unwrap } from "./index.ts";

afterEach(() => vi.unstubAllGlobals());

function answer(respond: () => Promise<Response>) {
	vi.stubGlobal("fetch", vi.fn(respond));
	return unwrap(
		createApiClient({ baseUrl: "http://rito.test/api/v1" }).GET(
			"/identity/setup",
		),
	).then(
		(data) => data,
		(error: unknown) => error,
	);
}

test("resposta boa devolve só os dados", async () => {
	expect(await answer(async () => Response.json({ needed: true }))).toEqual({
		needed: true,
	});
});

test("erro da API mantém a mensagem, o código e o número do pedido", async () => {
	const error = await answer(async () =>
		Response.json(
			{ code: "conflict", message: "Já existe.", requestId: "r1" },
			{ status: 409 },
		),
	);
	expect(error).toBeInstanceOf(ApiError);
	expect(error).toMatchObject({
		code: "conflict",
		message: "Já existe.",
		status: 409,
		requestId: "r1",
	});
});

test("página de erro de um proxy não aparece para a pessoa", async () => {
	const error = await answer(
		async () => new Response("<html>Bad Gateway</html>", { status: 502 }),
	);
	expect(error).toMatchObject({ code: "unreachable", status: 502 });
	expect((error as Error).message).not.toContain("html");
});

test("sem rede vira aviso de conexão", async () => {
	const error = await answer(async () => {
		throw new TypeError("Failed to fetch");
	});
	expect(error).toMatchObject({ code: "offline", status: 0 });
});

test("resposta 204 não tem corpo", async () => {
	vi.stubGlobal("fetch", async () => new Response(null, { status: 204 }));
	const api = createApiClient({ baseUrl: "http://rito.test/api/v1" });
	const result = unwrap(
		api.DELETE("/identity/oab-registrations/{id}", {
			params: { path: { id: "x" } },
		}),
	);
	await expect(result).resolves.toBeUndefined();
});
