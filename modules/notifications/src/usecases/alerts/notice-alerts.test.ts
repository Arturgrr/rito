import {
	agentDraftCreated,
	deadlineConfirmed,
	documentReviewed,
	noticeChanged,
	noticeHandled,
	noticeReceived,
} from "@rito/contracts";
import { beforeEach, expect, test } from "vitest";
import {
	DEVICE,
	deadline,
	eventOf,
	expectNothingRevealing,
	handledEvent,
	notice,
	SECRET_TITLE,
} from "../../testing/fixtures.ts";
import { type Office, useOffices } from "../../testing/office.ts";

const { createOffice } = useOffices();
let office: Office;
beforeEach(() => {
	office = createOffice();
});

test("publicação nova avisa na tela, por e-mail e push, uma vez, sem revelar nada fora", async () => {
	await office.useCases.push.addPushSubscription.execute(office.user, DEVICE);
	const payload = notice();
	const id = crypto.randomUUID();
	await office.emit(noticeReceived, payload, { id });
	await office.emit(noticeReceived, payload, { id });
	await office.runJob("deliver-notifications");
	await office.runJob("deliver-notifications");

	const [item, ...others] = await office.inbox();
	expect(others).toEqual([]);
	expect(item).toMatchObject({
		category: "notice",
		title: "Nova publicação do TJMG",
		body: "Intimação, publicada em 29/12/2026\nProcesso 0000001-23.2024.8.13.0024",
	});
	expect(office.mails).toHaveLength(1);
	expect(office.pushes).toHaveLength(1);
	expect(office.mails[0]).toMatchObject({ to: "ana@example.com" });
	expect(office.mails[0]?.text).toContain(
		`https://rito.example.com/publicacoes?id=${payload.noticeId}`,
	);
	expectNothingRevealing(JSON.stringify([office.mails, office.pushes]));
});

test("tribunal que altera, cancela ou reativa publicação gera aviso claro, sem revelar nada fora", async () => {
	await office.useCases.push.addPushSubscription.execute(office.user, DEVICE);
	const payload = notice();
	await office.emit(noticeReceived, payload);
	const id = crypto.randomUUID();
	const cancelled = {
		...payload,
		change: "cancelled",
		reason: `Erro no nome de ${SECRET_TITLE}`,
	};
	await office.emit(noticeChanged, cancelled, { id });
	await office.emit(noticeChanged, cancelled, { id });
	const [latest, ...others] = await office.inbox(true);
	expect(others.map(({ title }) => title)).toEqual(["Nova publicação do TJMG"]);
	expect(latest).toMatchObject({
		category: "notice",
		title: "O tribunal cancelou uma publicação (TJMG)",
		path: `/publicacoes?id=${payload.noticeId}`,
	});
	expect(latest?.body).toBe(
		"Processo 0000001-23.2024.8.13.0024\nConfira se o prazo precisa mudar",
	);

	for (const change of ["reactivated", "rectified", "rectified"]) {
		await office.emit(noticeChanged, { ...payload, change, reason: null });
	}
	expect((await office.inbox(true)).map(({ title }) => title)).toEqual([
		"O tribunal alterou uma publicação (TJMG)",
		"O tribunal alterou uma publicação (TJMG)",
		"O tribunal reativou uma publicação que tinha cancelado (TJMG)",
		"O tribunal cancelou uma publicação (TJMG)",
		"Nova publicação do TJMG",
	]);
	await office.runJob("deliver-notifications");
	expect(office.mails[0]?.text).toContain("O tribunal cancelou uma publicação");
	expectNothingRevealing(JSON.stringify([office.mails, office.pushes]));
});

test("publicação tratada ou rascunho revisto encerra o aviso, em qualquer ordem de chegada", async () => {
	const payload = notice();
	const documentId = crypto.randomUUID();
	const reviewed = { documentId, outcome: "approved" };
	const drafted = { documentId, title: "Contestação", caseId: null };
	for (const [happened, happenedData, solved, solvedData] of [
		[noticeReceived, payload, noticeHandled, handledEvent(payload.noticeId)],
		[agentDraftCreated, drafted, documentReviewed, reviewed],
	] as const) {
		for (const late of [false, true]) {
			office = createOffice();
			const first = () =>
				office.emit(happened, happenedData, {
					occurredAt: "2026-12-28T09:00:00.000Z",
				});
			const second = () =>
				office.emit(solved, solvedData, {
					occurredAt: "2026-12-28T09:30:00.000Z",
				});
			if (late) await second();
			await first();
			if (!late) {
				expect(await office.inbox(true)).toHaveLength(1);
				await second();
			}
			expect(await office.inbox(true), `${solved.name} ${late}`).toEqual([]);
			await office.runJob("deliver-notifications");
			expect(office.mails).toEqual([]);
		}
	}
});

test("tribunal altera publicação depois de tratada: o aviso fica, mesmo com eventos trocados", async () => {
	const payload = notice();
	const { noticeId } = payload;
	const received = { occurredAt: "2026-12-28T09:00:00.000Z" };
	const handled = { occurredAt: "2026-12-28T09:30:00.000Z" };
	const changed = { occurredAt: "2026-12-28T09:45:00.000Z" };
	const steps = {
		received: () => office.emit(noticeReceived, payload, received),
		handled: () => office.emit(noticeHandled, handledEvent(noticeId), handled),
		changed: () =>
			office.emit(
				noticeChanged,
				{ ...payload, change: "rectified", reason: null },
				changed,
			),
	};
	for (const order of [
		["received", "handled", "changed"],
		["received", "changed", "handled"],
		["changed", "handled", "received"],
		["handled", "changed", "received"],
	] as const) {
		office = createOffice();
		for (const step of order) await steps[step]();
		expect(
			(await office.inbox(true)).map(({ title }) => title),
			order.join(),
		).toEqual(["O tribunal alterou uma publicação (TJMG)"]);
	}
});

test("primeiro dia: 65 publicações antigas viram um aviso e um e-mail; as recentes seguem separadas", async () => {
	await office.useCases.push.addPushSubscription.execute(office.user, DEVICE);
	const days = Array.from({ length: 65 }, (_, index) =>
		new Date(Date.UTC(2026, 9, 1 + Math.min(index, 60)))
			.toISOString()
			.slice(0, 10),
	);
	await Promise.all(
		days.map((availableOn, index) =>
			office.arrive(
				availableOn,
				deadline("2026-12-10", {
					status: "proposed",
					earliestOn: "2026-12-04",
					needsReading: index % 2 === 0,
				}),
			),
		),
	);
	await office.arrive("2026-12-23");
	await office.runJob("remind-deadlines");
	await office.runJob("deliver-notifications");
	expect((await office.titles()).sort()).toEqual([
		"Chegaram 65 publicações antigas, de 01/10/2026 a 30/11/2026",
		"Nova publicação do TJMG",
	]);
	expect(office.mails).toHaveLength(1);
	expect(office.pushes).toHaveLength(1);
	expect(office.mails[0]?.text).toContain(
		"Chegaram 65 publicações antigas, de 01/10/2026 a 30/11/2026. Veja o que ainda precisa de você.",
	);
	expectNothingRevealing(JSON.stringify([office.mails, office.pushes]));
});

test("publicação antiga com prazo ainda por vencer ou vencido há pouco lembra sozinha", async () => {
	const proposed = { status: "proposed" } as const;
	await office.arrive("2026-12-15", deadline("2026-12-30", proposed));
	await office.arrive("2026-12-15", deadline("2026-12-27", proposed));
	await office.arrive("2026-12-15", deadline("2026-12-22", proposed));
	// Já tinha passado pela data mais cedo, mas a outra está chegando.
	await office.arrive(
		"2026-12-10",
		deadline("2026-12-29", { ...proposed, earliestOn: "2026-12-18" }),
	);
	await office.runJob("remind-deadlines");
	expect((await office.titles()).sort()).toEqual([
		"Chegaram 4 publicações antigas, de 10/12/2026 a 15/12/2026",
		"Prazo pode ter vencido em 18/12/2026 (ou vence em 29/12/2026). Confira e confirme.",
		"Prazo vence em 30/12/2026 (quarta-feira). Ele ainda não foi conferido",
		"Prazo vencido em 27/12/2026 (domingo). Ele ainda não foi conferido",
	]);

	// Confirmado por uma pessoa, um prazo vencido volta a avisar sozinho.
	const confirmed = office.state.deadlines[2];
	if (!confirmed) throw new Error("faltou o prazo");
	confirmed.status = "open";
	await office.emit(deadlineConfirmed, eventOf(confirmed, "2026-12-15"));
	await office.runJob("remind-deadlines");
	expect(await office.titles()).toContain(
		"Prazo vencido em 22/12/2026 (terça-feira)",
	);
});

test("aviso agrupado: tratar diminui a quantidade; lido, a chegada seguinte abre outro sem novo e-mail no dia", async () => {
	const first = await office.arrive("2026-10-01");
	const second = await office.arrive("2026-11-05");
	await office.emit(noticeHandled, handledEvent(first));
	expect(await office.titles()).toEqual([
		"Chegou 1 publicação antiga, de 05/11/2026",
	]);
	await office.runJob("deliver-notifications");
	await office.runJob("send-daily-digest");
	expect(office.mails).toHaveLength(2);

	const [seen] = await office.inbox(true);
	await office.useCases.inbox.markNotificationRead.execute(
		office.user,
		seen?.id ?? "",
	);
	const third = await office.arrive("2026-12-01");
	expect(await office.titles()).toEqual([
		"Chegou 1 publicação antiga, de 01/12/2026",
	]);
	await office.runJob("deliver-notifications");
	expect(office.mails).toHaveLength(2);

	// Volta de uma falha longa, dias depois: um aviso só, no topo, com e-mail e no resumo.
	office.state.now = new Date("2027-01-11T10:00:00Z");
	await office.arrive("2027-01-04");
	expect(await office.titles()).toEqual([
		"Chegaram 2 publicações antigas, de 01/12/2026 a 04/01/2027",
	]);
	await office.runJob("deliver-notifications");
	expect(office.mails).toHaveLength(3);
	office.state.notices = [
		{
			id: second,
			courtCode: "TJMG",
			cnjNumber: null,
			caseId: null,
			availableOn: "2026-11-05",
			publishedOn: "2026-11-06",
			kind: "Intimação",
			handled: false,
			excerpt: "",
		},
	];
	await office.runJob("send-daily-digest");
	expect(office.mails[3]?.text).toContain(
		"Entre elas, 3 publicações que já chegaram antigas, de 05/11/2026 a 04/01/2027.",
	);

	await office.emit(noticeHandled, handledEvent(third));
	expect(await office.titles()).toEqual([
		"Chegou 1 publicação antiga, de 04/01/2027",
	]);
});

test("publicação antiga tratada antes de o aviso chegar não entra na conta", async () => {
	const payload = notice("2026-10-01");
	await office.emit(noticeHandled, handledEvent(payload.noticeId), {
		occurredAt: "2026-12-28T09:30:00.000Z",
	});
	await office.emit(noticeReceived, payload, {
		occurredAt: "2026-12-28T09:00:00.000Z",
	});
	expect(await office.inbox()).toEqual([]);
});
