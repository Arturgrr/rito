import {
	appointmentCancelled,
	appointmentScheduled,
	deadlineProposed,
} from "@rito/contracts";
import { beforeEach, expect, test } from "vitest";
import {
	appointment,
	appointmentEvent,
	deadline,
	eventOf,
	expectNothingRevealing,
	SECRET_TITLE,
} from "../../testing/fixtures.ts";
import { type Office, useOffices } from "../../testing/office.ts";

const { createOffice } = useOffices();
let office: Office;
beforeEach(() => {
	office = createOffice();
});

test("compromisso de dia inteiro avisa na manhã da véspera, não à meia-noite", async () => {
	// 30/12/2026, de meia-noite a meia-noite em São Paulo.
	const item = appointment("2026-12-30T03:00:00Z", {
		endsAt: "2026-12-31T03:00:00Z",
	});
	office.state.appointments = [item];
	for (const at of ["2026-12-29T03:10:00Z", "2026-12-29T11:50:00Z"]) {
		office.state.now = new Date(at);
		await office.runJob("remind-appointments");
		expect(await office.inbox(), at).toEqual([]);
	}
	office.state.now = new Date("2026-12-29T12:00:00Z");
	await office.runJob("remind-appointments");
	await office.runJob("remind-appointments");
	expect((await office.inbox()).map(({ title }) => title)).toEqual([
		"Audiência em 30/12/2026 (quarta-feira)",
	]);
});

test("lembrete de prazo sai em 5, 2, 1 dias, no dia e depois de vencido, sem repetir", async () => {
	office = createOffice("2026-12-22T10:00:00Z");
	office.state.deadlines = [deadline("2026-12-28")];
	const subjects: string[] = [];
	for (let day = 22; day <= 31; day++) {
		office.mails.length = 0;
		for (let run = 0; run < 3; run++) {
			await office.runJob("remind-deadlines");
			await office.runJob("deliver-notifications");
			office.advance(30);
		}
		subjects.push(...office.mails.map(({ subject }) => `${day} ${subject}`));
		office.advance(24 * 60 - 90);
	}
	const when = "28/12/2026 (segunda-feira)";
	expect(subjects).toEqual([
		`23 Rito: Prazo vence em ${when}`,
		`26 Rito: Prazo vence em ${when}`,
		`27 Rito: Prazo vence em ${when}`,
		`28 Rito: Prazo vence hoje, ${when}`,
		`29 Rito: Prazo vencido em ${when}`,
	]);
});

test("marco perdido com o servidor parado sai no dia seguinte", async () => {
	office.state.deadlines = [deadline("2027-01-01")];
	await office.runJob("remind-deadlines");
	expect(await office.inbox()).toHaveLength(1);
});

test("compromisso avisa um dia antes e perto da hora; remarcado, vale o horário novo", async () => {
	const item = appointment("2026-12-29T17:00:00Z");
	office.state.appointments = [item];
	office.state.now = new Date("2026-12-28T16:00:00Z");
	await office.runJob("remind-appointments");
	expect(await office.inbox()).toEqual([]);
	office.advance(60);
	await office.runJob("remind-appointments");
	await office.runJob("remind-appointments");
	await office.runJob("deliver-notifications");
	expect(office.mails.map(({ subject }) => subject)).toEqual([
		"Rito: Audiência em 29/12/2026 (terça-feira) às 14:00",
	]);
	expectNothingRevealing(JSON.stringify(office.mails));

	item.startsAt = "2026-12-29T19:00:00Z";
	item.endsAt = "2026-12-29T20:00:00Z";
	await office.emit(appointmentScheduled, appointmentEvent(item), {
		actor: { kind: "user", userId: crypto.randomUUID(), role: "admin" },
	});
	expect((await office.inbox(true)).map(({ title }) => title)).toEqual([
		"Na agenda: Audiência em 29/12/2026 (terça-feira) às 16:00",
	]);
	office.state.now = new Date("2026-12-29T17:10:00Z");
	office.mails.length = 0;
	await office.runJob("remind-appointments");
	await office.runJob("deliver-notifications");
	expect(office.mails).toHaveLength(1);
	expect(office.mails[0]?.text).toContain("às 16:00");

	item.status = "cancelled";
	await office.emit(appointmentCancelled, appointmentEvent(item));
	expect((await office.inbox(true)).map(({ title }) => title)).toEqual([
		"Compromisso de 29/12/2026 (terça-feira) às 16:00 foi cancelado",
	]);
	await office.runJob("remind-appointments");
	expect(await office.inbox(true)).toHaveLength(1);
});

test("prazo não conferido com duas datas avisa, lembra e resume pela mais cedo", async () => {
	office = createOffice("2026-12-14T10:00:00Z");
	const item = deadline("2027-01-22", {
		earliestOn: "2026-12-21",
		status: "proposed",
		cnjNumber: "00000012320248130024",
		warnings: ["Um alerta longo sobre o recesso.", "Outro alerta longo."],
	});
	office.state.deadlines = [item];
	await office.emit(deadlineProposed, eventOf(item, "2026-12-14"));
	const text =
		"Prazo pode vencer já em 21/12/2026 (ou em 22/01/2027). Confira e confirme.";
	expect(await office.inbox(true)).toMatchObject([
		{
			title: text,
			body: `${SECRET_TITLE}\nProcesso 0000001-23.2024.8.13.0024\nHá avisos para conferir`,
		},
	]);
	await office.runJob("deliver-notifications");
	await office.runJob("send-daily-digest");
	expect(office.mails).toHaveLength(2);
	expect(office.mails[0]?.text).toContain(text);
	expectNothingRevealing(JSON.stringify(office.mails));

	const seen: string[] = [];
	for (const day of [
		"2026-12-15",
		"2026-12-16",
		"2026-12-19",
		"2026-12-20",
		"2026-12-21",
		"2026-12-22",
		"2027-01-16",
		"2027-01-17",
		"2027-01-22",
		"2027-01-23",
	]) {
		office.state.now = new Date(`${day}T10:00:00Z`);
		office.mails.length = 0;
		await office.runJob("remind-deadlines");
		await office.runJob("deliver-notifications");
		seen.push(...office.mails.map(({ subject }) => `${day} ${subject}`));
		expect(await office.inbox(true), day).toHaveLength(1);
	}
	expect(seen).toEqual([
		`2026-12-16 Rito: ${text.replace(/\.$/, "")}`,
		`2026-12-19 Rito: ${text.replace(/\.$/, "")}`,
		`2026-12-20 Rito: ${text.replace(/\.$/, "")}`,
		"2026-12-21 Rito: Prazo pode vencer hoje, 21/12/2026 (ou em 22/01/2027). Confira e confirme",
		"2026-12-22 Rito: Prazo pode ter vencido em 21/12/2026 (ou vence em 22/01/2027). Confira e confirme",
		"2027-01-17 Rito: Prazo pode ter vencido em 21/12/2026 (ou vence em 22/01/2027). Confira e confirme",
		"2027-01-22 Rito: Prazo pode ter vencido em 21/12/2026 (ou vence hoje, 22/01/2027). Confira e confirme",
		"2027-01-23 Rito: Prazo pode ter vencido em 21/12/2026 (ou em 22/01/2027). Confira e confirme",
	]);
});
