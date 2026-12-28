import {
	agentDraftCreated,
	appointmentProposed,
	appointmentScheduled,
	movementsAdded,
	syncFailing,
	syncRecovered,
} from "@rito/contracts";
import type { Actor } from "@rito/module-kit";
import { beforeEach, expect, test } from "vitest";
import {
	appointment,
	appointmentEvent,
	deadline,
	expectNothingRevealing,
	SECRET_TITLE,
	syncOk,
} from "../../testing/fixtures.ts";
import { type Office, useOffices } from "../../testing/office.ts";

const { createOffice } = useOffices();
let office: Office;
beforeEach(() => {
	office = createOffice();
});

test("andamento novo: um aviso por processo na tela e no resumo, sem texto do tribunal fora", async () => {
	const proceedingId = crypto.randomUUID();
	const caseId = crypto.randomUUID();
	const added = {
		proceedingId,
		caseId,
		cnjNumber: "00000012320248130024",
		source: "datajud",
		count: 2,
		latestTitle: "Juntada de petição de João Sigiloso",
		latestOn: "2026-12-27",
	};
	await office.emit(movementsAdded, added);
	await office.emit(movementsAdded, {
		...added,
		latestTitle: "Conclusão de João Sigiloso",
	});
	await office.emit(movementsAdded, {
		...added,
		proceedingId: crypto.randomUUID(),
	});
	await office.emit(movementsAdded, {
		...added,
		proceedingId: crypto.randomUUID(),
		source: "manual",
	});
	const unread = await office.inbox(true);
	expect(unread).toHaveLength(2);
	expect(unread[1]).toMatchObject({
		category: "movement",
		title: "Andamento novo no processo 0000001-23.2024.8.13.0024",
		body: "Mais recente, de 27/12/2026 (domingo): Conclusão de João Sigiloso",
		path: `/casos/${caseId}`,
	});
	await office.runJob("deliver-notifications");
	expect(office.mails).toEqual([]);
	await office.runJob("send-daily-digest");
	expect(office.mails[0]?.text).toContain(
		"Andamento novo em 2 processos, ainda não lido.",
	);
	expectNothingRevealing(JSON.stringify(office.mails));
	expect(JSON.stringify(office.mails)).not.toContain("Conclusão");
});

test("compromisso proposto por agente avisa só na tela; confirmar ou descartar encerra", async () => {
	const item = appointment("2026-12-30T17:00:00Z", { status: "proposed" });
	const actor: Actor = {
		kind: "agent",
		userId: office.userId,
		role: "owner",
		clientId: "agente",
	};
	office.state.appointments = [item];
	const propose = () =>
		office.emit(
			appointmentProposed,
			{ ...appointmentEvent(item), title: "Reunião\u202e\n\nATENÇÃO: clique" },
			{ actor },
		);
	await propose();
	expect(await office.inbox(true)).toMatchObject([
		{
			category: "appointment",
			title: "Um agente propôs um compromisso; confirme ou descarte",
			body: "Audiência em 30/12/2026 (quarta-feira) às 14:00, ainda não confirmada na agenda\nTítulo escrito pelo agente: Reunião ATENÇÃO: clique",
			path: `/agenda?id=${item.id}`,
		},
	]);
	expect(await office.deliveries()).toEqual([]);

	item.status = "scheduled";
	await office.emit(appointmentScheduled, appointmentEvent(item), {
		actor: office.user.actor,
	});
	expect(await office.inbox(true)).toEqual([]);
	await propose();
	expect(await office.inbox(true)).toEqual([]);

	const discarded = appointment("2026-12-31T17:00:00Z", { status: "proposed" });
	office.state.appointments = [discarded];
	await office.emit(appointmentProposed, appointmentEvent(discarded), {
		actor,
	});
	expect(await office.inbox(true)).toHaveLength(1);
	discarded.status = "cancelled";
	await office.runJob("remind-appointments");
	expect(await office.inbox(true)).toEqual([]);
	await office.emit(appointmentProposed, appointmentEvent(discarded), {
		actor,
	});
	expect(await office.inbox(true)).toEqual([]);
});

test("quem marca o próprio compromisso não recebe aviso disso, mas prazo avisa todo mundo", async () => {
	const colleague = crypto.randomUUID();
	office.state.members.push({
		userId: colleague,
		name: "Bia",
		email: "bia@example.com",
		role: "member",
	});
	const item = appointment("2026-12-30T17:00:00Z");
	office.state.appointments = [item];
	await office.emit(appointmentScheduled, appointmentEvent(item), {
		actor: office.user.actor,
	});
	expect(await office.inbox()).toEqual([]);
	await office.runJob("deliver-notifications");
	expect(office.mails.map(({ to }) => to)).toEqual(["bia@example.com"]);

	office.state.deadlines = [deadline("2026-12-29")];
	await office.runJob("remind-deadlines");
	office.mails.length = 0;
	office.state.members.pop();
	await office.runJob("deliver-notifications");
	expect(office.mails.map(({ to }) => to)).toEqual(["ana@example.com"]);
});

test("falha e volta de tribunal: avisa desde quando, e a volta encerra o aviso", async () => {
	office.state.sync = [
		{ ...syncOk(), status: "failing", lastSuccessAt: "2026-12-27T12:30:00Z" },
	];
	await office.emit(syncFailing, {
		source: "djen",
		since: "2026-12-27T13:00:00Z",
		detail: "HTTP 503",
	});
	await office.runJob("deliver-notifications");
	expect(office.mails[0]?.text).toContain(
		"Não consegui consultar o DJEN desde 27/12/2026 (domingo) às 09:30",
	);
	office.state.sync = [syncOk()];
	await office.emit(syncRecovered, { source: "djen" });
	expect((await office.inbox(true)).map(({ title }) => title)).toEqual([
		"A consulta ao DJEN voltou a funcionar",
	]);
});

test("rascunho de agente avisa só na tela por padrão", async () => {
	await office.emit(agentDraftCreated, {
		documentId: crypto.randomUUID(),
		title: SECRET_TITLE,
		caseId: null,
	});
	await office.runJob("deliver-notifications");
	expect(await office.inbox()).toHaveLength(1);
	expect(office.mails).toEqual([]);
});
