// @vitest-environment jsdom
import { afterEach, expect, test, vi } from "vitest";

afterEach(() => {
	vi.unstubAllGlobals();
	vi.resetModules();
	Reflect.deleteProperty(navigator, "serviceWorker");
});

test.each([204, 503])(
	"ao sair, o aparelho deixa de receber avisos (servidor responde %i)",
	async (status) => {
		const requests: string[] = [];
		vi.stubGlobal("PushManager", class {});
		vi.stubGlobal("Notification", class {});
		// O `Request` do Node não resolve endereço relativo, como o navegador faz.
		vi.stubGlobal(
			"Request",
			class extends Request {
				constructor(url: string, init?: RequestInit) {
					super(new URL(url, "http://rito.test"), init);
				}
			},
		);
		vi.stubGlobal("fetch", async (request: Request) => {
			requests.push(`${request.method} ${new URL(request.url).search}`);
			return new Response(null, { status });
		});
		const unsubscribe = vi.fn(async () => true);
		const endpoint = "https://push.example/abc";
		Object.defineProperty(navigator, "serviceWorker", {
			configurable: true,
			value: {
				getRegistration: async () => ({
					pushManager: {
						getSubscription: async () => ({ endpoint, unsubscribe }),
					},
				}),
			},
		});
		localStorage.setItem("rito:push-owner", "maria");

		// O cliente da API guarda o `fetch` ao ser criado.
		const { disablePushOnSignOut } = await import("./push.ts");
		await disablePushOnSignOut();

		expect(requests).toEqual([
			`DELETE ?endpoint=${encodeURIComponent(endpoint)}`,
		]);
		expect(unsubscribe).toHaveBeenCalledOnce();
		expect(localStorage.getItem("rito:push-owner")).toBeNull();
	},
);
