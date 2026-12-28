/*
 * Faz só duas coisas: mostra avisos (push) e, sem internet, uma página dizendo isso.
 * Nunca guarda tela nem resposta da API: prazo velho com cara de atual é pior que tela de erro.
 */
const CACHE = "rito-offline-1";
const OFFLINE_PAGE = "/offline.html";

self.addEventListener("install", (event) => {
	event.waitUntil(
		caches
			.open(CACHE)
			.then((cache) =>
				cache.add(new Request(OFFLINE_PAGE, { cache: "reload" })),
			)
			.then(() => self.skipWaiting()),
	);
});

self.addEventListener("activate", (event) => {
	event.waitUntil(
		caches
			.keys()
			.then((names) =>
				Promise.all(
					names
						.filter((name) => name !== CACHE)
						.map((name) => caches.delete(name)),
				),
			)
			.then(() => self.clients.claim()),
	);
});

self.addEventListener("fetch", (event) => {
	const { request } = event;
	if (request.mode !== "navigate") return;
	if (/^\/(api|mcp|\.well-known)(\/|$)/.test(new URL(request.url).pathname)) {
		return;
	}
	event.respondWith(
		fetch(request).catch(async () => {
			const cache = await caches.open(CACHE);
			return (await cache.match(OFFLINE_PAGE)) ?? Response.error();
		}),
	);
});

/** Corpo esperado: `{ "title": string, "body"?: string, "url"?: "https://.../prazos?id=...", "tag"?: string }`. */
self.addEventListener("push", (event) => {
	let message = {};
	try {
		message = event.data?.json() ?? {};
	} catch {
		// Aviso sem corpo legível ainda precisa aparecer: o navegador exige.
	}
	event.waitUntil(
		self.registration.showNotification(message.title || "Rito", {
			body: message.body || "Há uma novidade no Rito.",
			icon: "/icon-192.png",
			lang: "pt-BR",
			tag: message.tag,
			data: { url: message.url },
		}),
	);
});

self.addEventListener("notificationclick", (event) => {
	event.notification.close();
	const { origin } = self.location;
	const target = new URL(event.notification.data?.url || "/hoje", origin);
	// Um aviso só abre tela do próprio Rito.
	const url = target.origin === origin ? target.href : `${origin}/hoje`;
	event.waitUntil(
		self.clients
			.matchAll({ type: "window", includeUncontrolled: true })
			.then(async (windows) => {
				const [open] = windows;
				if (!open) return self.clients.openWindow(url);
				await open.focus();
				return open.navigate(url).catch(() => self.clients.openWindow(url));
			}),
	);
});
