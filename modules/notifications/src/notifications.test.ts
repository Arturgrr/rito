import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import {
	type AppointmentSummary,
	agentDraftCreated,
	appointmentCancelled,
	appointmentProposed,
	appointmentScheduled,
	type DeadlineSummary,
	deadlineChanged,
	deadlineCompleted,
	deadlineConfirmed,
	deadlineProposed,
	documentReviewed,
	type FailedTask,
	type Member,
	movementsAdded,
	type NoticeSummary,
	noticeChanged,
	noticeHandled,
	noticeReceived,
	type OabRegistration,
	type SyncStatus,
	syncFailing,
	syncRecovered,
} from "@rito/contracts";
import { createTestDatabase, type TestDatabase } from "@rito/db/testing";
import type { Mail } from "@rito/mailer";
import {
	type Actor,
	type EventDefinition,
	type RequestContext,
	systemContext,
} from "@rito/module-kit";
import {
	asAgent,
	createModuleTestApp,
	recordingJobQueue,
	silentLogger,
	testContext,
} from "@rito/module-kit/testing";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { generateVAPIDKeys } from "web-push";
import {
	createNotifications,
	type NotificationsDeps,
} from "./core/notifications.ts";
import {
	isPushEndpoint,
	type PushMessage,
	type PushTarget,
} from "./core/push.ts";
import { notificationsRoutes } from "./http/routes.ts";
import { notificationsModule } from "./index.ts";

const SECRET_TITLE = "Contestação de João Sigiloso <script>";
const DEVICE = {
	endpoint: "https://fcm.googleapis.com/fcm/send/aparelho-1",
	p256dh: generateVAPIDKeys().publicKey,
	auth: "b".repeat(22),
};

let database: TestDatabase;
beforeAll(async () => {
	database = await createTestDatabase([
		{
			database: notificationsModule.database,
			migrationsFolder: fileURLToPath(
				new URL("../migrations", import.meta.url),
			),
		},
	]);
});
afterAll(() => database?.close());

/** Um escritório com contratos falsos que o teste altera à vontade, e relógio controlado. */
function createOffice(at = "2026-12-28T10:00:00Z") {
	const user = testContext();
	const userId = user.actor.kind === "user" ? user.actor.userId : "";
	const state = {
		now: new Date(at),
		members: [
			{ userId, name: "Ana", email: "ana@example.com", role: "owner" },
		] as Member[],
		deadlines: [] as DeadlineSummary[],
		appointments: [] as AppointmentSummary[],
		notices: [] as NoticeSummary[],
		sync: [syncOk()] as SyncStatus[],
		oabs: [
			{
				id: crypto.randomUUID(),
				userId,
				lawyerName: "Ana",
				number: "123456",
				state: "MG",
			},
		] as OabRegistration[],
		failedTasks: [] as FailedTask[],
		mailConfigured: true,
		mailError: null as Error | null,
		pushResult: "sent" as "sent" | "gone" | Error,
		down: new Set<string>(),
	};
	const mails: Mail[] = [];
	const pushes: (PushMessage & PushTarget)[] = [];
	const answer = async <T>(name: string, value: () => T): Promise<T> => {
		if (state.down.has(name)) throw new Error(`${name} fora do ar`);
		return value();
	};
	const unused = async () => {
		throw new Error("não usado neste módulo");
	};
	const deps: NotificationsDeps = {
		identity: {
			listActiveTenants: unused,
			getTenant: unused,
			listOabRegistrations: () => answer("identity", () => state.oabs),
			listMembers: () => answer("identity", () => state.members),
		},
		deadlines: {
			publicationDate: unused,
			compute: unused,
			listByCase: unused,
			listPending: (_ctx, { until }) =>
				answer("deadlines", () =>
					state.deadlines.filter(
						(item) =>
							item.earliestOn <= until &&
							["proposed", "open"].includes(item.status),
					),
				),
		},
		agenda: {
			listBetween: (_ctx, { from, to }) =>
				answer("agenda", () =>
					state.appointments.filter(
						(item) =>
							Date.parse(item.startsAt) < Date.parse(to) &&
							Date.parse(item.endsAt) > Date.parse(from),
					),
				),
		},
		courts: {
			listUnhandledNotices: (_ctx, limit) =>
				answer("courts", () => state.notices.slice(0, limit)),
			syncStatus: () => answer("courts", () => state.sync),
		},
		system: {
			listFailedTasks: () => answer("system", () => state.failedTasks),
		},
		mailer: {
			get configured() {
				return state.mailConfigured;
			},
			async send(mail) {
				if (state.mailError) throw state.mailError;
				mails.push(mail);
			},
		},
	};
	const build = () =>
		createNotifications({
			db: database.forModule("notifications"),
			deps,
			push: {
				publicKey: "chave",
				async send(target, message) {
					if (state.pushResult instanceof Error) throw state.pushResult;
					if (state.pushResult === "sent")
						pushes.push({ ...target, ...message });
					return state.pushResult;
				},
			},
			publicUrl: "https://rito.example.com",
			jobs: recordingJobQueue(),
			logger: silentLogger,
			now: () => state.now,
		});
	let service = build();
	const system = systemContext(user.tenantId, "teste");
	return {
		user,
		userId,
		state,
		mails,
		pushes,
		get service() {
			return service;
		},
		/** O módulo lê na subida quais canais existem. */
		restart() {
			service = build();
		},
		advance(minutes: number) {
			state.now = new Date(state.now.getTime() + minutes * 60_000);
		},
		async runJob(name: string) {
			const job = service.jobs.find((item) => item.name === name);
			if (!job) throw new Error(`sem rotina ${name}`);
			await job.run(system, {});
		},
		async emit(
			event: EventDefinition,
			payload: unknown,
			options: { id?: string; actor?: Actor; occurredAt?: string } = {},
		) {
			for (const subscription of service.subscriptions) {
				if (subscription.event.name !== event.name) continue;
				await subscription.handle(system, {
					id: options.id ?? crypto.randomUUID(),
					name: event.name,
					tenantId: user.tenantId,
					occurredAt: options.occurredAt ?? state.now.toISOString(),
					actor: options.actor ?? { kind: "system", job: "x" },
					payload,
				});
			}
		},
		inbox: async (unreadOnly = false) =>
			(await service.inbox.list(user, { page: 1, pageSize: 100, unreadOnly }))
				.items,
		deliveries: async () =>
			(
				await service.inbox.listDeliveries(user, {
					page: 1,
					pageSize: 100,
					failedOnly: false,
				})
			).items,
	};
}

function syncOk(): SyncStatus {
	return {
		source: "djen",
		status: "ok",
		lastSuccessAt: "2026-12-28T09:00:00Z",
		detail: null,
	};
}

const deadline = (
	dueOn: string,
	overrides: Partial<DeadlineSummary> = {},
): DeadlineSummary => ({
	id: crypto.randomUUID(),
	title: SECRET_TITLE,
	status: "open",
	dueOn,
	earliestOn: dueOn,
	needsReading: false,
	caseId: null,
	noticeId: null,
	cnjNumber: null,
	warnings: [],
	...overrides,
});
/** Data única, como fica depois de uma pessoa confirmar. */
function moveTo(item: DeadlineSummary, dueOn: string) {
	item.dueOn = dueOn;
	item.earliestOn = dueOn;
}
const appointment = (
	startsAt: string,
	overrides: Partial<AppointmentSummary> = {},
): AppointmentSummary => ({
	id: crypto.randomUUID(),
	title: SECRET_TITLE,
	kind: "hearing",
	status: "scheduled",
	startsAt,
	endsAt: new Date(Date.parse(startsAt) + 3_600_000).toISOString(),
	location: "2ª Vara de Família",
	caseId: null,
	...overrides,
});
const eventOf = (
	item: DeadlineSummary,
	noticeAvailableOn: string | null = null,
) => ({
	deadlineId: item.id,
	caseId: null,
	title: item.title,
	dueOn: item.dueOn,
	earliestOn: item.earliestOn,
	needsReading: item.needsReading,
	noticeAvailableOn,
});
const changeOf = (
	item: DeadlineSummary,
	previousDueOn = item.dueOn,
	noticeAvailableOn: string | null = null,
) => ({
	...eventOf(item, noticeAvailableOn),
	status: item.status,
	previousDueOn,
});
const appointmentEvent = (item: AppointmentSummary) => ({
	appointmentId: item.id,
	caseId: null,
	title: item.title,
	startsAt: item.startsAt,
});
const notice = (availableOn = "2026-12-28") => ({
	noticeId: crypto.randomUUID(),
	courtCode: "TJMG",
	cnjNumber: "00000012320248130024",
	proceedingId: null,
	caseId: null,
	availableOn,
	publishedOn: "2026-12-29",
	kind: "Intimação",
	court: "2ª Vara de Família",
	text: `Fica intimado ${SECRET_TITLE}, CPF 111.444.777-35`,
	secret: false,
	republicationOf: null,
});

const handledEvent = (noticeId: string) => ({ noticeId, dismiss: "nothing" });

let office: ReturnType<typeof createOffice>;
beforeEach(() => {
	office = createOffice();
});

function expectNothingRevealing(text: string) {
	for (const secret of [
		"João",
		"Sigiloso",
		"<script>",
		"111.444",
		"0000001",
		"Família",
	]) {
		expect(text).not.toContain(secret);
	}
}

test("publicação nova avisa na tela, por e-mail e push, uma vez, sem revelar nada fora", async () => {
	await office.service.push.subscribe(office.user, DEVICE);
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
	await office.service.push.subscribe(office.user, DEVICE);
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

test("muitas publicações juntas viram um e-mail e um push", async () => {
	await office.service.push.subscribe(office.user, DEVICE);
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
	await office.service.inbox.markRead(office.user, seen?.id ?? "");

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

test("tarefa interna que falhou avisa dono e administrador, sem repetir, e aparece no resumo", async () => {
	office.state.members.push({
		userId: crypto.randomUUID(),
		name: "Bia",
		email: "bia@example.com",
		role: "member",
	});
	const failure = (task: string): FailedTask => ({
		id: crypto.randomUUID(),
		module: "deadlines",
		task,
		failedAt: "2026-12-28T09:00:00Z",
	});
	await office.runJob("check-failed-tasks");
	expect(await office.inbox()).toEqual([]);
	office.state.failedTasks = [failure("a")];
	await office.runJob("check-failed-tasks");
	office.state.failedTasks.push(failure("a"));
	await office.runJob("check-failed-tasks");
	const [item, ...others] = await office.inbox(true);
	expect(others).toEqual([]);
	expect(item).toMatchObject({
		category: "system",
		title: "O Rito não conseguiu concluir 2 tarefas internas",
		body: expect.stringContaining("Prazos ou avisos podem estar faltando."),
	});
	const [total] = await database.asOwner<{ count: string }>(
		"select count(*) from notifications.notifications where tenant_id = $1",
		[office.user.tenantId],
	);
	expect(total?.count).toBe("1");

	await office.service.inbox.markRead(office.user, item?.id ?? "");
	await office.runJob("check-failed-tasks");
	expect(await office.inbox(true)).toEqual([]);
	office.state.failedTasks.push(failure("b"));
	await office.runJob("check-failed-tasks");
	expect(await office.inbox(true)).toHaveLength(1);

	await office.runJob("send-daily-digest");
	expect(office.mails[0]?.subject).toContain("tarefas internas com falha");
	expect(office.mails[0]?.text).toContain(
		"O Rito não conseguiu concluir 3 tarefas internas. Prazos ou avisos podem estar faltando.",
	);
	office.state.failedTasks = [];
	await office.runJob("check-failed-tasks");
	expect(await office.inbox(true)).toEqual([]);
});

test("sem OAB cadastrada, o resumo pede o cadastro em vez de falar em falha", async () => {
	office.state.oabs = [];
	office.state.sync = [
		{
			source: "djen",
			status: "never_ran",
			lastSuccessAt: null,
			detail: "Nada para consultar: cadastre a OAB ou um processo.",
		},
	];
	await office.runJob("send-daily-digest");
	const [mail] = office.mails;
	expect(mail?.subject).toBe(
		"Resumo de 28/12/2026 (segunda-feira): cadastre sua OAB",
	);
	expect(mail?.text).toContain(
		"Nenhuma OAB cadastrada: o Rito não está procurando suas publicações.",
	);
	expect(mail?.text).not.toContain("nenhuma vez");

	const failing = createOffice();
	failing.state.oabs = [];
	failing.state.sync = [{ ...syncOk(), status: "failing" }];
	await failing.runJob("send-daily-digest");
	expect(failing.mails[0]?.subject).toContain(
		"cadastre sua OAB, falha em consulta a tribunal",
	);
	const waiting = createOffice();
	waiting.state.sync = [
		{ ...syncOk(), status: "never_ran", lastSuccessAt: null },
	];
	await waiting.runJob("send-daily-digest");
	expect(waiting.mails[0]?.subject).toContain("tribunal ainda não consultado");
	expect(waiting.mails[0]?.subject).not.toContain("falha");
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

test("a pessoa vê os próprios aparelhos com push e pode tirar um que perdeu", async () => {
	const { push } = office.service;
	await push.subscribe(office.user, DEVICE);
	const [device, ...others] = await push.listDevices(office.user);
	expect(others).toEqual([]);
	expect(device).toEqual({
		id: expect.any(String),
		endpointHash: createHash("sha256").update(DEVICE.endpoint).digest("hex"),
		service: "Google",
		createdAt: expect.any(String),
	});
	const colleague: RequestContext = {
		...office.user,
		actor: { kind: "user", userId: crypto.randomUUID(), role: "member" },
	};
	expect(await push.listDevices(colleague)).toEqual([]);
	const id = device?.id ?? "";
	await push.removeDevice(colleague, id);
	expect(await push.listDevices(office.user)).toHaveLength(1);
	await push.removeDevice(office.user, id);
	expect(await push.listDevices(office.user)).toEqual([]);
	const agent = asAgent(office.user);
	for (const attempt of [
		push.listDevices(agent),
		push.removeDevice(agent, id),
	]) {
		await expect(attempt).rejects.toMatchObject({ code: "human_required" });
	}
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
	expect(await office.service.health()).toMatchObject({ status: "degraded" });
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
	expect(await other.service.health()).toEqual({ status: "ok" });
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
	await database.asOwner(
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
	await office.service.push.subscribe(office.user, DEVICE);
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
	const left = await database.asOwner(
		"select id from notifications.push_subscriptions where tenant_id = $1",
		[office.user.tenantId],
	);
	expect(left).toEqual([]);
});

test("push só aceita endereço https de serviço conhecido", async () => {
	for (const endpoint of [
		"https://fcm.googleapis.com/fcm/send/x",
		"https://updates.push.services.mozilla.com/wpush/v2/x",
		"https://web.push.apple.com/x",
		"https://wns2-bl2p.notify.windows.com/w/?token=x",
	]) {
		expect(isPushEndpoint(endpoint), endpoint).toBe(true);
	}
	for (const endpoint of [
		"http://fcm.googleapis.com/x",
		"https://fcm.googleapis.com:8443/x",
		"https://fcm.googleapis.com.evil.com/x",
		"https://evil.com/fcm.googleapis.com",
		"https://user:pw@fcm.googleapis.com/x",
		"https://fcm.googleapis.com@evil.com/x",
		"https://evilpush.apple.com/x",
		"https://127.0.0.1/x",
		"https://169.254.169.254/latest",
		"file:///etc/passwd",
		"x",
	]) {
		expect(isPushEndpoint(endpoint), endpoint).toBe(false);
		await expect(
			office.service.push.subscribe(office.user, { ...DEVICE, endpoint }),
		).rejects.toMatchObject({ code: "invalid_input" });
	}
});

test("push com chave malformada é recusado", async () => {
	await expect(
		office.service.push.subscribe(office.user, {
			...DEVICE,
			p256dh: `B${"a".repeat(86)}`,
		}),
	).rejects.toMatchObject({ code: "invalid_input" });
});

test("resumo da manhã: conteúdo, uma vez por dia e só com dados mínimos", async () => {
	const overdue = deadline("2026-12-23");
	office.state.deadlines = [
		overdue,
		deadline("2026-12-28"),
		deadline("2026-12-30", {
			status: "proposed",
			warnings: ["sem calendário"],
		}),
		deadline("2027-01-04"),
		deadline("2027-01-05"),
	];
	office.state.appointments = [
		appointment("2026-12-29T17:00:00Z"),
		appointment("2026-12-30T17:00:00Z"),
	];
	office.state.notices = Array.from({ length: 3 }, () => ({
		id: crypto.randomUUID(),
		courtCode: "TJMG",
		cnjNumber: "00000012320248130024",
		caseId: null,
		availableOn: "2026-12-24",
		publishedOn: "2026-12-28",
		kind: "Intimação",
		handled: false,
		excerpt: SECRET_TITLE,
	}));
	office.state.sync = [
		{
			source: "djen",
			status: "failing",
			lastSuccessAt: "2026-12-26T10:15:00Z",
			detail: "ECONNRESET",
		},
		{
			source: "datajud",
			status: "never_ran",
			lastSuccessAt: null,
			detail: null,
		},
	];
	await office.runJob("send-daily-digest");
	office.advance(20);
	await office.runJob("send-daily-digest");
	expect(office.mails).toHaveLength(1);
	const [mail] = office.mails;
	expect(mail?.subject).toBe(
		"Resumo de 28/12/2026 (segunda-feira): 1 prazo vencido, 1 para hoje, falha em consulta a tribunal",
	);
	const text = mail?.text ?? "";
	const inOrder = [
		"CONSULTAS AOS TRIBUNAIS COM PROBLEMA",
		"Não consegui consultar o DJEN desde 26/12/2026 (sábado) às 07:15",
		"PRAZOS VENCIDOS",
		"23/12/2026",
		`https://rito.example.com/prazos?id=${overdue.id}`,
		"VENCEM HOJE",
		"28/12/2026",
		"VENCEM NOS PRÓXIMOS 7 DIAS",
		"30/12/2026 (quarta-feira): ainda não conferido, há um alerta sobre a data",
		"04/01/2027",
		"3 publicações esperando leitura",
		"Audiência em 29/12/2026 (terça-feira) às 14:00",
	];
	let at = -1;
	for (const part of inOrder) {
		const found = text.indexOf(part, at + 1);
		expect(found, part).toBeGreaterThan(at);
		at = found;
	}
	expect(text).not.toContain("05/01/2027");
	expect(text).not.toContain("30/12/2026 (quarta-feira) às");
	expect(text).not.toContain("DataJud");
	expect(text).not.toContain("ECONNRESET");
	expectNothingRevealing(JSON.stringify(mail));

	office.advance(24 * 60);
	await office.runJob("send-daily-digest");
	expect(office.mails).toHaveLength(2);
});

test("resumo: fonte fora do ar nunca aparece como nada a fazer", async () => {
	for (const name of ["deadlines", "courts", "agenda"]) {
		office.state.down.add(name);
	}
	await office.runJob("send-daily-digest");
	const text = office.mails[0]?.text ?? "";
	expect(text).toContain("Não consegui carregar os prazos agora");
	expect(text).toContain("Não consegui carregar as publicações agora");
	expect(text).toContain("Não consegui carregar a agenda agora");
	expect(text).toContain("Não consegui verificar se as consultas");
	expect(text).not.toContain("Nenhum");
});

test("resumo vazio sai em dia de semana e não no fim de semana", async () => {
	await office.runJob("send-daily-digest");
	expect(office.mails[0]?.text).toContain("Nenhum prazo vencido");
	const saturday = createOffice("2027-01-02T10:00:00Z");
	await saturday.runJob("send-daily-digest");
	expect(saturday.mails).toEqual([]);
	const sunday = createOffice("2027-01-03T10:00:00Z");
	sunday.state.deadlines = [deadline("2027-01-04")];
	await sunday.runJob("send-daily-digest");
	expect(sunday.mails).toHaveLength(1);
});

test("preferências: padrão seguro, aviso crítico não some de todos os canais", async () => {
	const { preferences } = office.service;
	const off = { inApp: false, email: false, push: false };
	for (const category of [
		"deadline",
		"notice",
		"court_sync",
		"appointment",
	] as const) {
		await expect(
			preferences.update(office.user, category, off),
		).rejects.toMatchObject({ code: "unprocessable" });
	}
	await preferences.update(office.user, "deadline", { ...off, inApp: true });
	await preferences.update(office.user, "digest", off);
	office.state.deadlines = [deadline("2026-12-29")];
	await office.runJob("remind-deadlines");
	await office.runJob("send-daily-digest");
	expect(office.mails).toEqual([]);
	expect(await office.inbox()).toHaveLength(1);
	expect(await preferences.list(office.user)).toContainEqual({
		category: "deadline",
		inApp: true,
		email: false,
		push: false,
		inAppLocked: true,
	});

	await preferences.update(office.user, "document", off);
	await office.emit(agentDraftCreated, {
		documentId: crypto.randomUUID(),
		title: "x",
		caseId: null,
	});
	expect(await office.inbox()).toHaveLength(1);
});

test("um escritório ou pessoa não vê nem marca aviso de outro", async () => {
	office.state.deadlines = [deadline("2026-12-29")];
	await office.runJob("remind-deadlines");
	const [item] = await office.inbox();
	const id = item?.id ?? "";
	const colleague: RequestContext = {
		...office.user,
		actor: { kind: "user", userId: crypto.randomUUID(), role: "owner" },
	};
	const { inbox } = office.service;
	for (const stranger of [testContext(), colleague]) {
		expect(await inbox.unreadCount(stranger)).toEqual({ unread: 0 });
		await expect(inbox.markRead(stranger, id)).rejects.toMatchObject({
			code: "not_found",
		});
		await inbox.markAllRead(stranger, id);
	}
	expect(await inbox.unreadCount(office.user)).toEqual({ unread: 1 });
	await inbox.markRead(office.user, id);
	expect(await inbox.unreadCount(office.user)).toEqual({ unread: 0 });
});

/** Uma chegada como a do Rito real: a publicação e o que ele achou no texto dela. */
async function arrive(availableOn: string, item?: DeadlineSummary) {
	const payload = notice(availableOn);
	await office.emit(noticeReceived, payload);
	if (item) {
		office.state.deadlines.push(item);
		await office.emit(deadlineProposed, eventOf(item, availableOn));
	}
	return payload.noticeId;
}
const titles = async (unreadOnly = true) =>
	(await office.inbox(unreadOnly)).map(({ title }) => title);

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

test("mudar qualquer uma das duas datas, ou confirmar, atualiza o aviso", async () => {
	const item = deadline("2027-02-22", {
		earliestOn: "2027-02-10",
		status: "proposed",
	});
	office.state.deadlines = [item];
	await office.emit(deadlineProposed, eventOf(item));
	item.dueOn = "2027-02-24";
	await office.emit(deadlineChanged, changeOf(item, "2027-02-22"));
	expect(await titles()).toEqual([
		"Prazo pode vencer já em 10/02/2027 (ou em 24/02/2027). Confira e confirme.",
	]);
	item.earliestOn = "2027-02-12";
	await office.emit(deadlineChanged, changeOf(item));
	expect(await titles()).toEqual([
		"Prazo pode vencer já em 12/02/2027 (ou em 24/02/2027). Confira e confirme.",
	]);
	item.status = "open";
	moveTo(item, "2027-02-24");
	await office.emit(deadlineConfirmed, eventOf(item));
	expect(await titles()).toEqual([]);
	const all = JSON.stringify(await office.inbox());
	expect(all).not.toContain("pode vencer");
	expect(all).toContain("Agora vence em 24/02/2027");
	await office.runJob("deliver-notifications");
	expect(office.mails).toEqual([]);
});

test("resumo separa o que venceu do que pode ter vencido e do que é só para ler", async () => {
	const proposed = { status: "proposed" } as const;
	office.state.deadlines = [
		deadline("2027-01-22", { ...proposed, earliestOn: "2026-12-21" }),
		deadline("2027-01-25", { ...proposed, earliestOn: "2026-12-28" }),
		deadline("2027-01-26", { ...proposed, earliestOn: "2026-12-30" }),
		deadline("2026-12-20", { ...proposed, needsReading: true }),
	];
	await office.runJob("send-daily-digest");
	const [mail] = office.mails;
	expect(mail?.subject).toBe(
		"Resumo de 28/12/2026 (segunda-feira): 1 prazo que pode ter vencido, 1 para hoje",
	);
	const text = mail?.text ?? "";
	const inOrder = [
		"PRAZOS QUE PODEM TER VENCIDO",
		"Prazo pode ter vencido em 21/12/2026 (ou vence em 22/01/2027): ainda não conferido.",
		"VENCEM HOJE",
		"Prazo pode vencer hoje, 28/12/2026 (ou em 25/01/2027)",
		"VENCEM NOS PRÓXIMOS 7 DIAS",
		"Prazo pode vencer já em 30/12/2026 (ou em 26/01/2027)",
		"PUBLICAÇÕES PARA LER",
		"Data provisória: 20/12/2026",
	].map((part) => text.indexOf(part));
	expect(inOrder).not.toContain(-1);
	expect(inOrder).toEqual(inOrder.toSorted((a, b) => a - b));
	expect(text).not.toContain("PRAZOS VENCIDOS");
	expectNothingRevealing(JSON.stringify(mail));
});

test("primeiro dia: 65 publicações antigas viram um aviso e um e-mail; as recentes seguem separadas", async () => {
	await office.service.push.subscribe(office.user, DEVICE);
	const days = Array.from({ length: 65 }, (_, index) =>
		new Date(Date.UTC(2026, 9, 1 + Math.min(index, 60)))
			.toISOString()
			.slice(0, 10),
	);
	await Promise.all(
		days.map((availableOn, index) =>
			arrive(
				availableOn,
				deadline("2026-12-10", {
					status: "proposed",
					earliestOn: "2026-12-04",
					needsReading: index % 2 === 0,
				}),
			),
		),
	);
	await arrive("2026-12-23");
	await office.runJob("remind-deadlines");
	await office.runJob("deliver-notifications");
	expect((await titles()).sort()).toEqual([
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
	await arrive("2026-12-15", deadline("2026-12-30", proposed));
	await arrive("2026-12-15", deadline("2026-12-27", proposed));
	await arrive("2026-12-15", deadline("2026-12-22", proposed));
	// Já tinha passado pela data mais cedo, mas a outra está chegando.
	await arrive(
		"2026-12-10",
		deadline("2026-12-29", { ...proposed, earliestOn: "2026-12-18" }),
	);
	await office.runJob("remind-deadlines");
	expect((await titles()).sort()).toEqual([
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
	expect(await titles()).toContain("Prazo vencido em 22/12/2026 (terça-feira)");
});

test("aviso agrupado: tratar diminui a quantidade; lido, a chegada seguinte abre outro sem novo e-mail no dia", async () => {
	const first = await arrive("2026-10-01");
	const second = await arrive("2026-11-05");
	await office.emit(noticeHandled, handledEvent(first));
	expect(await titles()).toEqual(["Chegou 1 publicação antiga, de 05/11/2026"]);
	await office.runJob("deliver-notifications");
	await office.runJob("send-daily-digest");
	expect(office.mails).toHaveLength(2);

	const [seen] = await office.inbox(true);
	await office.service.inbox.markRead(office.user, seen?.id ?? "");
	const third = await arrive("2026-12-01");
	expect(await titles()).toEqual(["Chegou 1 publicação antiga, de 01/12/2026"]);
	await office.runJob("deliver-notifications");
	expect(office.mails).toHaveLength(2);

	// Volta de uma falha longa, dias depois: um aviso só, no topo, com e-mail e no resumo.
	office.state.now = new Date("2027-01-11T10:00:00Z");
	await arrive("2027-01-04");
	expect(await titles()).toEqual([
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
	expect(await titles()).toEqual(["Chegou 1 publicação antiga, de 04/01/2027"]);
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

const reading = (date: string, overrides: Partial<DeadlineSummary> = {}) =>
	deadline(date, { status: "proposed", needsReading: true, ...overrides });

test("publicação para ler lembra na véspera útil e no dia, mesmo com o aviso lido, e nunca como prazo vencido", async () => {
	office = createOffice("2026-12-28T10:00:00Z");
	await office.service.push.subscribe(office.user, DEVICE);
	// Segunda-feira: a véspera útil é sexta, dia 1º.
	const item = reading("2027-01-04", { cnjNumber: "00000012320248130024" });
	await arrive("2026-12-28", item);
	expect(await titles()).toEqual(["Nova publicação do TJMG"]);
	const [seen] = await office.inbox();
	await office.service.inbox.markRead(office.user, seen?.id ?? "");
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
	expect(await titles()).toEqual([]);
	await office.runJob("remind-deadlines");
	expect(await titles()).toEqual(["Prazo vence em 08/01/2027 (sexta-feira)"]);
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
	expect(await titles()).toEqual([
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
	expect(await titles()).toEqual([]);

	office.advance(24 * 60);
	await office.runJob("remind-deadlines");
	expect(await titles()).toEqual([
		"Há publicação para ler: pode ter prazo até 30/12/2026",
	]);
	// A data provisória mudou: o lembrete antigo sai, e o da data nova vem na hora dela.
	moveTo(third, "2027-01-12");
	await office.emit(
		deadlineChanged,
		changeOf(third, "2026-12-30", "2026-12-28"),
	);
	expect(await titles()).toEqual([]);
	office.state.now = new Date("2027-01-11T10:00:00Z");
	await office.runJob("remind-deadlines");
	expect(await titles()).toEqual([
		"Há publicação para ler: pode ter prazo até 12/01/2027",
	]);
});

test("lembrete não lido de publicação que passou da data não some quando sai outro", async () => {
	office.state.deadlines = [reading("2026-12-28"), reading("2026-12-31")];
	await office.runJob("remind-deadlines");
	office.advance(2 * 24 * 60);
	await office.runJob("remind-deadlines");
	expect(await titles()).toEqual([
		"Há publicação para ler: pode ter prazo até 31/12/2026",
		"Há publicação para ler: pode ter prazo até 28/12/2026",
	]);
});

test("publicação antiga para ler só lembra se a data provisória ainda vai chegar", async () => {
	await arrive("2026-12-01", reading("2026-12-22"));
	await arrive("2026-12-15", reading("2026-12-29"));
	await office.runJob("remind-deadlines");
	expect(await titles()).toEqual([
		"Há publicação para ler: pode ter prazo até 29/12/2026",
		"Chegaram 2 publicações antigas, de 01/12/2026 a 15/12/2026",
	]);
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
	expect(await titles()).toHaveLength(1);
});

test("marcar tudo como lido não esconde o que chegou depois", async () => {
	await office.emit(noticeReceived, notice());
	const [seen] = await office.inbox();
	await office.emit(noticeReceived, notice());
	await office.service.inbox.markAllRead(office.user, seen?.id ?? "");
	expect(await office.inbox(true)).toHaveLength(1);
});

test("agente de IA não usa nada deste módulo", async () => {
	const agent = asAgent(office.user);
	const { inbox, preferences, push } = office.service;
	const page = { page: 1, pageSize: 10 };
	const id = crypto.randomUUID();
	for (const attempt of [
		inbox.list(agent, { ...page, unreadOnly: false }),
		inbox.unreadCount(agent),
		inbox.markRead(agent, id),
		inbox.markAllRead(agent, id),
		inbox.listDeliveries(agent, { ...page, failedOnly: false }),
		preferences.list(agent),
		preferences.update(agent, "digest", {
			inApp: false,
			email: false,
			push: false,
		}),
		push.subscribe(agent, DEVICE),
		push.unsubscribe(agent, DEVICE.endpoint),
	]) {
		await expect(attempt).rejects.toMatchObject({ code: "human_required" });
	}
});

test("sem e-mail configurado, avisa na saúde e continua avisando na tela", async () => {
	office.state.mailConfigured = false;
	office.restart();
	expect(await office.service.health()).toMatchObject({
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

test("rotas: lista, conta, marca, preferências e push", async () => {
	await office.emit(noticeReceived, notice());
	const app = await createModuleTestApp(
		{ api: {}, routes: notificationsRoutes(office.service) },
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
