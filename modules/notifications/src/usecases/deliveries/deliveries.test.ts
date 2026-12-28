import { noticeReceived } from "@rito/contracts";
import { beforeEach, expect, test } from "vitest";
import { generateVAPIDKeys } from "web-push";
import { notificationsModule } from "../../index.ts";
import { DEVICE, deadline, moveTo, notice } from "../../testing/fixtures.ts";
import { type Office, useOffices } from "../../testing/office.ts";

const { asOwner, createOffice } = useOffices();
let office: Office;
beforeEach(() => {
	office = createOffice();
});

test("muitas publicações juntas viram um e-mail e um push", async () => {
	await office.useCases.push.addPushSubscription.execute(office.user, DEVICE);
	for (let index = 0; index < 25; index++) {
		await office.emit(noticeReceived, notice());
	}
	await office.runJob("deliver-notifications");
	expect(office.mails).toHaveLength(1);
	expect(office.mails[0]?.subject).toBe("Rito: 25 avisos");
	expect(office.mails[0]?.text).toContain("e mais 5");
	expect(office.pushes).toHaveLength(1);
	expect(office.pushes[0]?.body.split("\n")).toHaveLength(4);
	expect(await office.inbox()).toHaveLength(25);
	const sent = await office.deliveries();
	expect(sent).toHaveLength(50);
	expect(sent.every(({ status }) => status === "sent")).toBe(true);
});

test("a tela de envios mostra motivo simples, nunca detalhe técnico", async () => {
	for (const [error, shown] of [
		[
			new Error("O serviço de e-mail recusou o envio (validation_error)."),
			"O serviço de e-mail recusou o envio.",
		],
		[
			new TypeError("Cannot read properties of undefined (reading 'x')"),
			"O envio falhou por um problema no Rito.",
		],
		[
			new Error("connect ECONNREFUSED 10.0.0.1:443"),
			"O envio falhou por um problema no Rito.",
		],
	] as const) {
		office = createOffice();
		office.state.mailError = error;
		office.state.deadlines = [deadline("2026-12-29")];
		await office.runJob("remind-deadlines");
		await office.runJob("deliver-notifications");
		expect((await office.deliveries())[0]?.lastError).toBe(shown);
	}
});

test("prazo cumprido, dispensado ou remarcado antes do envio não gera e-mail errado", async () => {
	const [done, dismissed, moved, kept] = [
		deadline("2026-12-29"),
		deadline("2026-12-29"),
		deadline("2026-12-29"),
		deadline("2026-12-30"),
	];
	office.state.deadlines = [done, dismissed, moved, kept];
	await office.runJob("remind-deadlines");
	done.status = "done";
	dismissed.status = "dismissed";
	moveTo(moved, "2027-01-20");
	await office.runJob("deliver-notifications");
	expect(office.mails).toHaveLength(1);
	expect(office.mails[0]?.text).toContain(`/prazos?id=${kept.id}`);
	expect(office.mails[0]?.text).not.toContain("29/12/2026");
	const statuses = (await office.deliveries()).map(({ status }) => status);
	expect(statuses.sort()).toEqual([
		"cancelled",
		"cancelled",
		"cancelled",
		"sent",
	]);

	await office.runJob("remind-deadlines");
	expect((await office.inbox(true)).map(({ path }) => path)).toEqual([
		`/prazos?id=${kept.id}`,
	]);

	moveTo(moved, "2026-12-28");
	await office.runJob("remind-deadlines");
	await office.runJob("deliver-notifications");
	expect(office.mails.at(-1)?.subject).toBe(
		"Rito: Prazo vence hoje, 28/12/2026 (segunda-feira)",
	);
});

test("se não dá para conferir a situação, o lembrete sai mesmo assim", async () => {
	office.state.deadlines = [deadline("2026-12-29")];
	await office.runJob("remind-deadlines");
	office.state.down.add("deadlines");
	await office.runJob("deliver-notifications");
	expect(office.mails).toHaveLength(1);
});

test("lista de pessoas fora do ar não gasta tentativa nem atrasa a fila", async () => {
	office.state.deadlines = [deadline("2026-12-29")];
	await office.runJob("remind-deadlines");
	office.state.down.add("identity");
	await expect(office.runJob("deliver-notifications")).rejects.toThrow();
	office.state.down.clear();
	await office.runJob("deliver-notifications");
	expect(office.mails).toHaveLength(1);
	expect((await office.deliveries())[0]?.attempts).toBe(1);
});

test("um lote com erro inesperado não segura os outros avisos", async () => {
	office.state.deadlines = [deadline("2026-12-29")];
	await office.runJob("remind-deadlines");
	office.state.deadlines.push({
		...deadline("2026-12-31"),
		get warnings(): string[] {
			throw new Error("dado inesperado");
		},
	});
	await office.runJob("send-daily-digest");
	expect(office.mails).toHaveLength(1);
	expect(office.mails[0]?.subject).not.toContain("Resumo");
	expect(
		(await office.deliveries()).map(({ status }) => status).sort(),
	).toEqual(["failed", "sent"]);
});

test("e-mail que falha tenta de novo com o mesmo lote e fica visível como falha", async () => {
	office.state.mailError = new Error(
		"O serviço de e-mail recusou o envio (rate_limit).",
	);
	office.state.deadlines = [deadline("2027-01-02")];
	await office.runJob("remind-deadlines");
	await office.runJob("deliver-notifications");
	expect(await office.deliveries()).toMatchObject([
		{
			status: "failed",
			attempts: 1,
			willRetry: true,
			lastError: "O serviço de e-mail recusou o envio.",
		},
	]);
	expect(
		await office.useCases.deliveries.getDeliveryHealth.execute(),
	).toMatchObject({ status: "degraded" });
	await office.runJob("deliver-notifications");
	expect((await office.deliveries())[0]?.attempts).toBe(1);

	for (let round = 0; round < 7; round++) {
		office.advance(12 * 60);
		await office.runJob("deliver-notifications");
	}
	expect((await office.deliveries())[0]).toMatchObject({
		status: "failed",
		attempts: 8,
		willRetry: false,
	});

	const other = createOffice();
	other.state.mailError = new Error("fora");
	other.state.deadlines = [deadline("2026-12-29")];
	await other.runJob("remind-deadlines");
	await other.runJob("deliver-notifications");
	other.state.mailError = null;
	other.advance(2);
	await other.runJob("deliver-notifications");
	await other.runJob("deliver-notifications");
	expect(other.mails).toHaveLength(1);
	expect(other.mails[0]?.idempotencyKey).toMatch(/^rito-[0-9a-f-]{36}-/);
	expect(await other.useCases.deliveries.getDeliveryHealth.execute()).toEqual({
		status: "ok",
	});
});

test("dois processos enviando ao mesmo tempo não repetem o e-mail", async () => {
	office.state.deadlines = [deadline("2026-12-29"), deadline("2026-12-28")];
	await office.runJob("remind-deadlines");
	await Promise.all(
		[1, 2, 3].map(() => office.runJob("deliver-notifications")),
	);
	expect(office.mails).toHaveLength(1);
});

test("envio de processo que caiu no meio é retomado", async () => {
	office.state.deadlines = [deadline("2026-12-29")];
	await office.runJob("remind-deadlines");
	await asOwner(
		"update notifications.deliveries set status = 'sending', claimed_at = $2 where tenant_id = $1",
		[office.user.tenantId, office.state.now],
	);
	await office.runJob("deliver-notifications");
	expect(office.mails).toHaveLength(0);
	office.advance(11);
	await office.runJob("deliver-notifications");
	expect(office.mails).toHaveLength(1);
});

test("push: inscrição vencida é apagada e a pessoa vê que não há aparelho", async () => {
	await office.useCases.push.addPushSubscription.execute(office.user, DEVICE);
	office.state.pushResult = "gone";
	office.state.mailConfigured = false;
	office.restart();
	office.state.deadlines = [deadline("2026-12-29")];
	await office.runJob("remind-deadlines");
	await office.runJob("deliver-notifications");
	const push = (await office.deliveries()).find(
		({ channel }) => channel === "push",
	);
	expect(push).toMatchObject({ status: "failed", willRetry: false });
	const left = await asOwner(
		"select id from notifications.push_subscriptions where tenant_id = $1",
		[office.user.tenantId],
	);
	expect(left).toEqual([]);
});

test("sem e-mail configurado, avisa na saúde e continua avisando na tela", async () => {
	office.state.mailConfigured = false;
	office.restart();
	expect(
		await office.useCases.deliveries.getDeliveryHealth.execute(),
	).toMatchObject({
		status: "degraded",
		detail: expect.stringContaining("E-mail não configurado"),
	});
	const module = notificationsModule;
	const env = { PUBLIC_URL: "https://rito.example.com" };
	expect(module.env.safeParse(env).success).toBe(true);
	const keys = generateVAPIDKeys();
	expect(
		module.env.safeParse({ ...env, VAPID_PUBLIC_KEY: keys.publicKey }).success,
	).toBe(false);
	expect(
		module.env.safeParse({
			...env,
			VAPID_PUBLIC_KEY: keys.publicKey,
			VAPID_PRIVATE_KEY: keys.privateKey,
			VAPID_SUBJECT: "mailto:contato@example.com",
		}).success,
	).toBe(true);
});
