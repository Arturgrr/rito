import { deadlineChanged, deadlineConfirmed } from "@rito/contracts";
import { beforeEach, expect, test } from "vitest";
import {
	changeOf,
	DEVICE,
	eventOf,
	expectNothingRevealing,
	moveTo,
	reading,
	SECRET_TITLE,
} from "../../testing/fixtures.ts";
import { type Office, useOffices } from "../../testing/office.ts";

const { createOffice } = useOffices();
let office: Office;
beforeEach(() => {
	office = createOffice();
});

test("publicação para ler lembra na véspera útil e no dia, mesmo com o aviso lido, e nunca como prazo vencido", async () => {
	office = createOffice("2026-12-28T10:00:00Z");
	await office.useCases.push.addPushSubscription.execute(office.user, DEVICE);
	// Segunda-feira: a véspera útil é sexta, dia 1º.
	const item = reading("2027-01-04", { cnjNumber: "00000012320248130024" });
	await office.arrive("2026-12-28", item);
	expect(await office.titles()).toEqual(["Nova publicação do TJMG"]);
	const [seen] = await office.inbox();
	await office.useCases.inbox.markNotificationRead.execute(
		office.user,
		seen?.id ?? "",
	);
	await office.runJob("deliver-notifications");
	office.mails.length = 0;
	office.pushes.length = 0;

	const sent: string[] = [];
	for (let day = 0; day < 10; day++) {
		for (let run = 0; run < 2; run++) {
			await office.runJob("remind-deadlines");
			await office.runJob("deliver-notifications");
		}
		const on = office.state.now.toISOString().slice(0, 10);
		sent.push(...office.mails.map(({ subject }) => `${on} ${subject}`));
		expect(office.pushes).toHaveLength(office.mails.length);
		expectNothingRevealing(JSON.stringify([office.mails, office.pushes]));
		office.mails.length = 0;
		office.pushes.length = 0;
		office.advance(24 * 60);
	}
	const text = "Há publicação para ler: pode ter prazo até 04/01/2027";
	expect(sent).toEqual([
		`2027-01-01 Rito: ${text}`,
		`2027-01-04 Rito: ${text}`,
	]);
	expect(await office.inbox(true)).toMatchObject([
		{
			title: text,
			body: `${SECRET_TITLE}\nProcesso 0000001-23.2024.8.13.0024`,
			path: `/prazos?id=${item.id}`,
		},
	]);
	expect(JSON.stringify(await office.inbox())).not.toContain("vencido");

	// Alguém achou o prazo no texto e confirmou: daí em diante é prazo como os outros.
	item.status = "open";
	moveTo(item, "2027-01-08");
	await office.emit(deadlineConfirmed, eventOf(item, "2026-12-28"));
	expect(await office.titles()).toEqual([]);
	await office.runJob("remind-deadlines");
	expect(await office.titles()).toEqual([
		"Prazo vence em 08/01/2027 (sexta-feira)",
	]);
});

test("várias publicações para ler viram um lembrete, que diminui e se encerra conforme são resolvidas", async () => {
	const [first, second, third] = [
		reading("2026-12-28"),
		reading("2026-12-29"),
		reading("2026-12-30"),
	];
	office.state.deadlines = [first, second, third];
	await office.runJob("remind-deadlines");
	await office.runJob("remind-deadlines");
	await office.runJob("deliver-notifications");
	expect(await office.titles()).toEqual([
		"Há 2 publicações para ler: a mais urgente pode ter prazo até 28/12/2026",
	]);
	expect(office.mails).toHaveLength(1);

	first.status = "dismissed";
	await office.emit(deadlineChanged, changeOf(first));
	expect(await office.inbox(true)).toMatchObject([
		{
			title: "Há publicação para ler: pode ter prazo até 29/12/2026",
			path: `/prazos?id=${second.id}`,
		},
	]);
	// Sem o evento, a rotina percebe sozinha.
	second.status = "dismissed";
	await office.runJob("remind-deadlines");
	expect(await office.titles()).toEqual([]);

	office.advance(24 * 60);
	await office.runJob("remind-deadlines");
	expect(await office.titles()).toEqual([
		"Há publicação para ler: pode ter prazo até 30/12/2026",
	]);
	// A data provisória mudou: o lembrete antigo sai, e o da data nova vem na hora dela.
	moveTo(third, "2027-01-12");
	await office.emit(
		deadlineChanged,
		changeOf(third, "2026-12-30", "2026-12-28"),
	);
	expect(await office.titles()).toEqual([]);
	office.state.now = new Date("2027-01-11T10:00:00Z");
	await office.runJob("remind-deadlines");
	expect(await office.titles()).toEqual([
		"Há publicação para ler: pode ter prazo até 12/01/2027",
	]);
});

test("lembrete não lido de publicação que passou da data não some quando sai outro", async () => {
	office.state.deadlines = [reading("2026-12-28"), reading("2026-12-31")];
	await office.runJob("remind-deadlines");
	office.advance(2 * 24 * 60);
	await office.runJob("remind-deadlines");
	expect(await office.titles()).toEqual([
		"Há publicação para ler: pode ter prazo até 31/12/2026",
		"Há publicação para ler: pode ter prazo até 28/12/2026",
	]);
});

test("publicação antiga para ler só lembra se a data provisória ainda vai chegar", async () => {
	await office.arrive("2026-12-01", reading("2026-12-22"));
	await office.arrive("2026-12-15", reading("2026-12-29"));
	await office.runJob("remind-deadlines");
	expect(await office.titles()).toEqual([
		"Há publicação para ler: pode ter prazo até 29/12/2026",
		"Chegaram 2 publicações antigas, de 01/12/2026 a 15/12/2026",
	]);
});
