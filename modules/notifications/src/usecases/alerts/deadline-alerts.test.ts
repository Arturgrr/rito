import {
	deadlineChanged,
	deadlineCompleted,
	deadlineConfirmed,
	deadlineProposed,
} from "@rito/contracts";
import { beforeEach, expect, test } from "vitest";
import {
	changeOf,
	deadline,
	eventOf,
	moveTo,
	SECRET_TITLE,
} from "../../testing/fixtures.ts";
import { type Office, useOffices } from "../../testing/office.ts";

const { createOffice } = useOffices();
let office: Office;
beforeEach(() => {
	office = createOffice();
});

test("prazo proposto avisa; confirmar ou cumprir encerra, mesmo com eventos fora de ordem", async () => {
	const item = deadline("2026-12-30", { status: "proposed" });
	office.state.deadlines = [item];
	await office.emit(deadlineProposed, eventOf(item));
	expect((await office.inbox(true))[0]).toMatchObject({
		title:
			"Prazo proposto para 30/12/2026 (quarta-feira) espera sua conferência",
		body: SECRET_TITLE,
	});
	item.status = "open";
	await office.emit(deadlineConfirmed, eventOf(item));
	expect(await office.inbox(true)).toEqual([]);

	await office.runJob("remind-deadlines");
	expect(await office.inbox(true)).toHaveLength(1);
	item.status = "done";
	await office.emit(deadlineCompleted, eventOf(item));
	expect(await office.inbox(true)).toEqual([]);
	await office.runJob("deliver-notifications");
	expect(office.mails).toEqual([]);

	await office.emit(deadlineProposed, eventOf(item));
	expect(await office.inbox(true)).toEqual([]);
});

test("prazo que muda de data: nenhum aviso guarda a data antiga e o lembrete usa a nova", async () => {
	const item = deadline("2026-12-29");
	office.state.deadlines = [item];
	await office.runJob("remind-deadlines");
	const [seen] = await office.inbox();
	await office.useCases.inbox.markNotificationRead.execute(
		office.user,
		seen?.id ?? "",
	);

	moveTo(item, "2027-01-20");
	await office.emit(deadlineChanged, changeOf(item, "2026-12-29"));
	expect(await office.inbox()).toMatchObject([
		{
			title:
				"A data deste prazo mudou. Agora vence em 20/01/2027 (quarta-feira)",
			readAt: expect.any(String),
		},
	]);
	moveTo(item, "2026-12-30");
	await office.emit(deadlineChanged, changeOf(item, "2027-01-20"));
	await office.runJob("remind-deadlines");
	expect((await office.inbox(true)).map(({ title }) => title)).toEqual([
		"Prazo vence em 30/12/2026 (quarta-feira)",
	]);
	await office.runJob("deliver-notifications");
	const everything = JSON.stringify([await office.inbox(), office.mails]);
	expect(everything).not.toContain("29/12/2026");
	expect(everything).not.toContain("20/01/2027");
	expect(office.mails).toHaveLength(1);

	// Voltou para a primeira data: o lembrete dela precisa sair de novo.
	moveTo(item, "2026-12-29");
	await office.emit(deadlineChanged, changeOf(item, "2026-12-30"));
	await office.runJob("remind-deadlines");
	expect((await office.inbox(true)).map(({ title }) => title)).toEqual([
		"Prazo vence em 29/12/2026 (terça-feira)",
	]);
});

test("proposta com data nova pede conferência da data nova, e título novo atualiza o aviso", async () => {
	const item = deadline("2027-02-10", { status: "proposed" });
	office.state.deadlines = [item];
	await office.emit(deadlineProposed, eventOf(item));
	item.title = "Réplica";
	await office.emit(deadlineChanged, changeOf(item));
	expect(await office.inbox()).toMatchObject([
		{ body: "Réplica", readAt: null },
	]);
	moveTo(item, "2027-02-12");
	const change = changeOf(item, "2027-02-10");
	await office.emit(deadlineChanged, change);
	await office.emit(deadlineChanged, change);
	expect((await office.inbox(true)).map(({ title }) => title)).toEqual([
		"Prazo proposto para 12/02/2027 (sexta-feira) espera sua conferência",
	]);
	await office.runJob("deliver-notifications");
	expect(office.mails).toHaveLength(1);
	expect(office.mails[0]?.text).not.toContain("10/02/2027");
});

test("prazo dispensado encerra o aviso; reaberto na mesma data, avisa de novo", async () => {
	const item = deadline("2026-12-29");
	office.state.deadlines = [item];
	await office.runJob("remind-deadlines");
	item.status = "dismissed";
	await office.emit(deadlineChanged, changeOf(item));
	expect(await office.inbox(true)).toEqual([]);
	await office.runJob("remind-deadlines");
	await office.runJob("deliver-notifications");
	expect(office.mails).toEqual([]);

	item.status = "open";
	await office.emit(deadlineChanged, changeOf(item));
	await office.runJob("remind-deadlines");
	await office.runJob("remind-deadlines");
	expect(await office.inbox(true)).toHaveLength(1);
	await office.runJob("deliver-notifications");
	expect(office.mails).toHaveLength(1);

	// Evento atrasado da dispensa: vale a situação de agora.
	await office.emit(deadlineChanged, {
		...changeOf(item),
		status: "dismissed",
	});
	expect(await office.inbox(true)).toHaveLength(1);
});

test("prazo confirmado com outra data: o aviso antigo não sobra, em qualquer ordem", async () => {
	for (const order of ["confirmed", "changed", "only confirmed"]) {
		office = createOffice();
		const item = deadline("2027-02-10", { status: "proposed" });
		office.state.deadlines = [item];
		await office.emit(deadlineProposed, eventOf(item));
		item.status = "open";
		moveTo(item, "2027-02-12");
		const events = [
			() => office.emit(deadlineConfirmed, eventOf(item)),
			() => office.emit(deadlineChanged, changeOf(item, "2027-02-10")),
		];
		if (order === "changed") events.reverse();
		if (order === "only confirmed") events.pop();
		for (const send of events) await send();
		expect(await office.inbox(true), order).toEqual([]);
		expect(JSON.stringify(await office.inbox()), order).not.toContain(
			"10/02/2027",
		);
		await office.runJob("deliver-notifications");
		expect(office.mails, order).toEqual([]);
	}
});

test("mudar qualquer uma das duas datas, ou confirmar, atualiza o aviso", async () => {
	const item = deadline("2027-02-22", {
		earliestOn: "2027-02-10",
		status: "proposed",
	});
	office.state.deadlines = [item];
	await office.emit(deadlineProposed, eventOf(item));
	item.dueOn = "2027-02-24";
	await office.emit(deadlineChanged, changeOf(item, "2027-02-22"));
	expect(await office.titles()).toEqual([
		"Prazo pode vencer já em 10/02/2027 (ou em 24/02/2027). Confira e confirme.",
	]);
	item.earliestOn = "2027-02-12";
	await office.emit(deadlineChanged, changeOf(item));
	expect(await office.titles()).toEqual([
		"Prazo pode vencer já em 12/02/2027 (ou em 24/02/2027). Confira e confirme.",
	]);
	item.status = "open";
	moveTo(item, "2027-02-24");
	await office.emit(deadlineConfirmed, eventOf(item));
	expect(await office.titles()).toEqual([]);
	const all = JSON.stringify(await office.inbox());
	expect(all).not.toContain("pode vencer");
	expect(all).toContain("Agora vence em 24/02/2027");
	await office.runJob("deliver-notifications");
	expect(office.mails).toEqual([]);
});

test("proposta de agente sobre publicação antiga é novidade e avisa sozinha", async () => {
	const item = deadline("2027-02-10", { status: "proposed" });
	office.state.deadlines = [item];
	await office.emit(deadlineProposed, eventOf(item, "2026-12-01"), {
		actor: {
			kind: "agent",
			userId: office.userId,
			role: "owner",
			clientId: "agente",
		},
	});
	expect(await office.titles()).toHaveLength(1);
});
