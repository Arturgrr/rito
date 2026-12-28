import { noticeReceived } from "@rito/contracts";
import { createModuleTestApp } from "@rito/module-kit/testing";
import { beforeEach, expect, test } from "vitest";
import { DEVICE, notice } from "../../testing/fixtures.ts";
import { type Office, useOffices } from "../../testing/office.ts";
import { notificationsRoutes } from "./notifications.ts";

const { createOffice } = useOffices();
let office: Office;
beforeEach(() => {
	office = createOffice();
});

test("rotas: lista, conta, marca, preferências e push", async () => {
	await office.emit(noticeReceived, notice());
	const app = await createModuleTestApp(
		notificationsRoutes(office.useCases),
		() => office.user,
	);
	const listed = await app.inject("/?unreadOnly=true");
	expect(listed.statusCode, listed.body).toBe(200);
	const { items } = listed.json();
	expect((await app.inject("/unread-count")).json()).toEqual({ unread: 1 });
	expect(
		(await app.inject({ method: "POST", url: `/${items[0].id}/read` }))
			.statusCode,
	).toBe(204);
	expect((await app.inject("/unread-count")).json()).toEqual({ unread: 0 });
	expect((await app.inject("/preferences")).json()).toHaveLength(8);
	expect((await app.inject("/push/public-key")).json()).toEqual({
		publicKey: "chave",
	});
	const url = "/push/subscriptions";
	expect(
		(await app.inject({ method: "POST", url, payload: DEVICE })).statusCode,
	).toBe(204);
	expect((await app.inject(url)).json()).toMatchObject([{ service: "Google" }]);
	const evil = { ...DEVICE, endpoint: "https://evil.com/x" };
	expect(
		(await app.inject({ method: "POST", url, payload: evil })).statusCode,
	).toBe(400);
	expect(
		(
			await app.inject({
				method: "DELETE",
				url: `${url}?endpoint=${encodeURIComponent(DEVICE.endpoint)}`,
			})
		).statusCode,
	).toBe(204);
	expect((await app.inject("/deliveries")).json().total).toBe(1);
	await app.close();
});
