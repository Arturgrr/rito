import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import type { CaseSummary, CasesApi } from "@rito/contracts";
import { createTestDatabase, type TestDatabase } from "@rito/db/testing";
import {
	type AgentTool,
	addDays,
	notFound,
	type RequestContext,
	systemContext,
	today,
} from "@rito/module-kit";
import {
	asAgent,
	createModuleTestApp,
	silentLogger,
	testContext,
} from "@rito/module-kit/testing";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { agendaRoutes } from "../../http/routes/agenda.ts";
import { docketModule } from "../../index.ts";
import { agendaTools } from "../../mcp/agenda-tools.ts";
import {
	type AppointmentUseCases,
	createAppointmentUseCases,
} from "./index.ts";

/** `cases` de mentira: o caso em `sealedIds` some para o agente, como manda o contrato. */
const known = new Map<string, CaseSummary>();
const sealedIds = new Set<string>();
let casesDown = false;
const unused = () => Promise.reject(new Error("não usado pela agenda"));
const cases: CasesApi = {
	async getByIds(ctx, ids) {
		if (casesDown) throw new Error("cases fora do ar");
		return ids.flatMap((id) => {
			const hidden = ctx.actor.kind === "agent" && sealedIds.has(id);
			return hidden ? [] : (known.get(id) ?? []);
		});
	},
	async require(ctx, id) {
		const [found] = await cases.getByIds(ctx, [id]);
		if (!found) throw notFound("Caso");
		return found;
	},
	search: unused,
	listByClient: unused,
	findProceedingByCnj: unused,
	listMonitoredProceedings: unused,
	markProceedingSealed: unused,
	appendMovements: unused,
};
function addCase(title: string, options: { sealed?: boolean } = {}) {
	const id = randomUUID();
	known.set(id, {
		id,
		title,
		area: "civil",
		status: "active",
		clientIds: [],
		proceedings: [],
	});
	if (options.sealed) sealedIds.add(id);
	return id;
}

let database: TestDatabase;
let useCases: AppointmentUseCases;
let agentTools: AgentTool[];
let app: Awaited<ReturnType<typeof createModuleTestApp>>;
let ctx: RequestContext;

beforeAll(async () => {
	database = await createTestDatabase([
		{
			database: docketModule.database,
			migrationsFolder: fileURLToPath(
				new URL("../../../migrations", import.meta.url),
			),
		},
	]);
	const db = database.forModule("docket");
	useCases = createAppointmentUseCases({ db, cases, logger: silentLogger });
	agentTools = agendaTools(useCases);
	app = await createModuleTestApp(agendaRoutes(useCases), () => ctx);
});
afterAll(async () => {
	await app?.close();
	await database?.close();
});
beforeEach(() => {
	ctx = testContext();
	casesDown = false;
});

const at = (startsAt: string, endsAt: string) => ({
	allDay: false as const,
	startsAt,
	endsAt,
});
const afternoon = at("2030-03-12T14:00:00-03:00", "2030-03-12T15:00:00-03:00");
const base = {
	title: "Audiência de instrução",
	kind: "hearing" as const,
	location: null,
	videoUrl: null,
	caseId: null,
	notes: null,
};

async function call(
	method: "GET" | "POST" | "PATCH",
	url: string,
	payload?: Record<string, unknown>,
) {
	const response = await app.inject({ method, url, payload });
	return { status: response.statusCode, body: response.json() };
}

async function create(overrides: Record<string, unknown> = {}) {
	const { status, body } = await call("POST", "/appointments", {
		title: base.title,
		kind: base.kind,
		when: afternoon,
		...overrides,
	});
	expect(status, JSON.stringify(body)).toBe(201);
	return body;
}

async function events(tenantId = ctx.tenantId) {
	const all = await database.pendingEvents("docket");
	return all.filter((event) => event.tenantId === tenantId);
}
const eventNames = async () =>
	(await events()).map(({ name, payload }) =>
		name === "audit.entry_recorded"
			? (payload as { action: string }).action
			: name,
	);

function tool(name: string) {
	const found = agentTools.find((item) => item.name === name);
	if (!found) throw new Error(`ferramenta ${name} não existe`);
	return found;
}

test("agendar grava, avisa os outros módulos e devolve o horário de São Paulo", async () => {
	const caseId = addCase("Silva x Banco");
	const created = await create({
		caseId,
		// O mesmo instante, escrito em UTC.
		when: at("2030-03-12T17:00:00Z", "2030-03-12T18:00:00Z"),
		videoUrl: "https://video.example/sala",
	});
	expect(created).toMatchObject({
		status: "scheduled",
		startsAt: "2030-03-12T14:00:00-03:00",
		startsOn: "2030-03-12",
		endsOn: "2030-03-12",
		caseTitle: "Silva x Banco",
		proposedByAgent: false,
		conflicts: [],
		history: [],
	});
	expect(await events()).toMatchObject([
		{
			name: "agenda.appointment_scheduled",
			payload: {
				appointmentId: created.id,
				caseId,
				title: base.title,
				startsAt: "2030-03-12T14:00:00-03:00",
			},
		},
		{
			name: "audit.entry_recorded",
			payload: { action: "appointment.scheduled", entityId: created.id },
		},
	]);
});

test("recusa horário invertido, caso inexistente e link que não é https", async () => {
	const attempt = async (overrides: Record<string, unknown>) =>
		(
			await call("POST", "/appointments", {
				title: base.title,
				kind: "meeting",
				when: afternoon,
				...overrides,
			})
		).status;
	expect(
		await attempt({ when: at(afternoon.endsAt, afternoon.startsAt) }),
	).toBe(400);
	expect(
		await attempt({ when: at("2030-03-12T14:00:00", "2030-03-12T15:00:00") }),
	).toBe(400);
	expect(
		await attempt({
			when: { allDay: true, startsOn: "2030-01-01", endsOn: "2032-01-01" },
		}),
	).toBe(400);
	expect(await attempt({ caseId: randomUUID() })).toBe(404);
	expect(await attempt({ videoUrl: "javascript:alert(1)" })).toBe(400);
	expect(await events()).toEqual([]);
});

test("choque de horário avisa mas não impede; encostar não é choque", async () => {
	const first = await create();
	const overlapping = await create({
		title: "Reunião com cliente",
		kind: "meeting",
		when: at("2030-03-12T14:30:00-03:00", "2030-03-12T15:30:00-03:00"),
	});
	expect(overlapping.conflicts).toMatchObject([{ id: first.id }]);
	const next = await create({
		when: at("2030-03-12T15:30:00-03:00", "2030-03-12T16:00:00-03:00"),
	});
	expect(next.conflicts).toEqual([]);

	await call("POST", `/appointments/${first.id}/cancel`, {});
	const { body } = await call("GET", `/appointments/${overlapping.id}`);
	expect(body.conflicts).toEqual([]);
});

test("remarcar avisa o novo horário e guarda o antigo no histórico", async () => {
	const { id } = await create();
	const moved = at("2030-04-02T09:00:00-03:00", "2030-04-02T10:00:00-03:00");
	const { status, body } = await call(
		"POST",
		`/appointments/${id}/reschedule`,
		{ when: moved, reason: "Redesignada pelo juízo" },
	);
	expect(status).toBe(200);
	expect(body).toMatchObject({
		status: "scheduled",
		startsAt: moved.startsAt,
		history: [
			{
				action: "rescheduled",
				reason: "Redesignada pelo juízo",
				previousStartsAt: afternoon.startsAt,
				previousEndsAt: afternoon.endsAt,
			},
		],
	});
	const scheduled = (await events()).filter(
		({ name }) => name === "agenda.appointment_scheduled",
	);
	// O id do evento é crescente: quem recebe fora de ordem sabe qual vale.
	expect(scheduled.map(({ payload }) => payload)).toMatchObject([
		{ appointmentId: id, startsAt: afternoon.startsAt },
		{ appointmentId: id, startsAt: moved.startsAt },
	]);

	// Repetir o mesmo horário não gera novo aviso nem histórico.
	const again = await call("POST", `/appointments/${id}/reschedule`, {
		when: moved,
	});
	expect(again.body.history).toHaveLength(1);
});

test("remarcações ao mesmo tempo ficam todas no histórico, sem horário perdido", async () => {
	const { id } = await create();
	const slots = [9, 10, 11].map((hour) => {
		const pad = String(hour).padStart(2, "0");
		return at(`2030-05-02T${pad}:00:00-03:00`, `2030-05-02T${pad}:30:00-03:00`);
	});
	await Promise.all(
		slots.map((when) =>
			useCases.rescheduleAppointment.execute(ctx, id, { when, reason: null }),
		),
	);
	const final = await useCases.getAppointment.execute(ctx, id);
	const seen = [
		...final.history.map((change) => change.previousStartsAt),
		final.startsAt,
	];
	expect(new Set(seen)).toEqual(
		new Set([afternoon.startsAt, ...slots.map((slot) => slot.startsAt)]),
	);
	const last = (await events())
		.filter(({ name }) => name === "agenda.appointment_scheduled")
		.at(-1);
	expect(last?.payload).toMatchObject({ startsAt: final.startsAt });
});

test("cancelar avisa os outros módulos e não se repete", async () => {
	const { id } = await create();
	const { body } = await call("POST", `/appointments/${id}/cancel`, {
		reason: "Acordo",
	});
	expect(body).toMatchObject({
		status: "cancelled",
		history: [{ action: "cancelled", reason: "Acordo" }],
	});
	expect(await eventNames()).toEqual([
		"agenda.appointment_scheduled",
		"appointment.scheduled",
		"agenda.appointment_cancelled",
		"appointment.cancelled",
	]);
	for (const action of ["cancel", "discard"]) {
		expect(
			(await call("POST", `/appointments/${id}/${action}`, {})).status,
		).toBe(409);
	}
	expect(
		(await call("POST", `/appointments/${id}/reschedule`, { when: afternoon }))
			.status,
	).toBe(409);
});

test("só dá para marcar como realizado depois de começar", async () => {
	const future = await create();
	expect(
		(await call("POST", `/appointments/${future.id}/complete`)).status,
	).toBe(422);
	const past = await create({
		when: at("2026-01-05T10:00:00-03:00", "2026-01-05T11:00:00-03:00"),
	});
	const { body } = await call("POST", `/appointments/${past.id}/complete`);
	expect(body).toMatchObject({ status: "done", history: [{ action: "done" }] });
});

test("alterar dados não mexe no que não veio e avisa se o título mudou", async () => {
	const { id } = await create({
		location: "Fórum, sala 3",
		notes: "levar rol",
	});
	const { body } = await call("PATCH", `/appointments/${id}`, {
		title: "Audiência una",
		location: null,
	});
	expect(body).toMatchObject({
		title: "Audiência una",
		location: null,
		notes: "levar rol",
	});
	const scheduled = (await events()).filter(
		({ name }) => name === "agenda.appointment_scheduled",
	);
	expect(scheduled.at(-1)?.payload).toMatchObject({ title: "Audiência una" });
	await call("PATCH", `/appointments/${id}`, { notes: null });
	expect(await eventNames()).toHaveLength(5);
	expect((await call("PATCH", `/appointments/${id}`, {})).status).toBe(400);
});

test("a lista por dia respeita a virada do mês em São Paulo", async () => {
	// 23:30 de 31 de março em São Paulo já é abril em UTC.
	await create({
		title: "Fim de março",
		when: at("2030-03-31T23:00:00-03:00", "2030-03-31T23:30:00-03:00"),
	});
	await create({
		title: "Dia inteiro",
		when: { allDay: true, startsOn: "2030-04-01", endsOn: "2030-04-02" },
	});
	const titles = async (from: string, to: string) =>
		(await call("GET", `/appointments?from=${from}&to=${to}`)).body.items.map(
			(item: { title: string }) => item.title,
		);
	expect(await titles("2030-03-01", "2030-03-31")).toEqual(["Fim de março"]);
	expect(await titles("2030-04-01", "2030-04-30")).toEqual(["Dia inteiro"]);
	expect(await titles("2030-04-02", "2030-04-02")).toEqual(["Dia inteiro"]);
	expect(await titles("2030-04-03", "2030-04-03")).toEqual([]);

	const [allDay] = await useCases.listAppointmentsBetween.execute(ctx, {
		from: "2030-04-01",
		to: "2030-04-01",
	});
	expect(allDay).toMatchObject({
		startsAt: "2030-04-01T00:00:00-03:00",
		endsAt: "2030-04-03T00:00:00-03:00",
	});
	const { body } = await call(
		"GET",
		"/appointments?from=2030-04-01&to=2030-04-01",
	);
	expect(body.items[0]).toMatchObject({
		startsOn: "2030-04-01",
		endsOn: "2030-04-02",
	});
});

test("cancelado só aparece quando pedido", async () => {
	const { id } = await create();
	await call("POST", `/appointments/${id}/cancel`, {});
	const range = "from=2030-03-01&to=2030-03-31";
	expect((await call("GET", `/appointments?${range}`)).body.total).toBe(0);
	expect(
		(await call("GET", `/appointments?${range}&status=cancelled`)).body.total,
	).toBe(1);
	expect(
		await useCases.listAppointmentsBetween.execute(ctx, {
			from: "2030-03-01",
			to: "2030-03-31",
		}),
	).toEqual([]);
});

test("um escritório não vê nem altera compromisso de outro", async () => {
	const { id } = await create();
	ctx = testContext();
	expect((await call("GET", `/appointments/${id}`)).status).toBe(404);
	expect((await call("POST", `/appointments/${id}/cancel`, {})).status).toBe(
		404,
	);
	expect(
		(await call("GET", "/appointments?from=2030-01-01&to=2030-12-31")).body
			.items,
	).toEqual([]);
	// Nem choque de horário vaza.
	expect((await create()).conflicts).toEqual([]);
});

test("se o módulo de casos cair, a agenda continua abrindo", async () => {
	await create({ caseId: addCase("Caso X") });
	casesDown = true;
	const { status, body } = await call(
		"GET",
		"/appointments?from=2030-03-01&to=2030-03-31",
	);
	expect(status).toBe(200);
	expect(body.items).toMatchObject([{ caseTitle: null }]);
	// Para o agente é o contrário: sem saber o que é sigiloso, não mostra nada.
	await expect(
		tool("list_appointments").run(asAgent(ctx), { from: "2030-03-01" }),
	).rejects.toThrow("cases fora do ar");
});

test("agente propõe, nada entra na agenda, e uma pessoa confirma ou descarta", async () => {
	const propose = (date: string) =>
		tool("propose_appointment").run(asAgent(ctx), {
			title: "Reunião com a cliente",
			kind: "meeting",
			date,
			startTime: "23:30",
		}) as Promise<{ id: string }>;
	const proposal = await propose("2030-06-30");
	expect(proposal).toMatchObject({
		status: "proposed",
		startsAt: "2030-06-30T23:30:00-03:00",
		endsAt: "2030-07-01T00:30:00-03:00",
	});
	expect(await events()).toMatchObject([
		{
			name: "agenda.appointment_proposed",
			actor: { kind: "agent" },
			payload: {
				appointmentId: proposal.id,
				caseId: null,
				title: "Reunião com a cliente",
				startsAt: "2030-06-30T23:30:00-03:00",
			},
		},
		{
			name: "audit.entry_recorded",
			payload: { action: "appointment.proposed" },
		},
	]);

	const { body } = await call("POST", `/appointments/${proposal.id}/confirm`);
	expect(body).toMatchObject({
		status: "scheduled",
		proposedByAgent: true,
		history: [{ action: "confirmed" }],
	});
	expect(await eventNames()).toContain("agenda.appointment_scheduled");
	expect(
		(await call("POST", `/appointments/${proposal.id}/confirm`)).status,
	).toBe(409);

	const other = await propose("2030-08-01");
	await call("POST", `/appointments/${other.id}/reschedule`, {
		when: afternoon,
	});
	await call("POST", `/appointments/${other.id}/discard`, {});
	// Proposta nunca virou lembrete, então mudar ou descartar não mexe em lembrete.
	const names = await eventNames();
	expect(names).not.toContain("agenda.appointment_cancelled");
	expect(
		names.filter((name) => name === "agenda.appointment_scheduled"),
	).toHaveLength(1);
	// Um aviso por proposta: confirmar, mudar ou descartar não repete.
	expect(
		names.filter((name) => name === "agenda.appointment_proposed"),
	).toHaveLength(2);
});

test("agente e rotina automática não agendam, confirmam, remarcam, cancelam nem alteram", async () => {
	const { id } = await create();
	const proposal = await useCases.proposeAppointment.execute(asAgent(ctx), {
		...base,
		date: "2030-03-12",
		startTime: "14:00",
		durationMinutes: 60,
	});
	const attempts: ((actor: RequestContext) => Promise<unknown>)[] = [
		(actor) =>
			useCases.createAppointment.execute(actor, { ...base, when: afternoon }),
		(actor) => useCases.confirmAppointment.execute(actor, proposal.id),
		(actor) => useCases.discardAppointment.execute(actor, proposal.id, null),
		(actor) =>
			useCases.updateAppointment.execute(actor, id, { title: "Outro" }),
		(actor) =>
			useCases.rescheduleAppointment.execute(actor, id, {
				when: afternoon,
				reason: null,
			}),
		(actor) => useCases.cancelAppointment.execute(actor, id, null),
		(actor) => useCases.completeAppointment.execute(actor, id),
	];
	for (const actor of [asAgent(ctx), systemContext(ctx.tenantId, "rotina")]) {
		for (const attempt of attempts) {
			await expect(attempt(actor)).rejects.toMatchObject({
				code: "human_required",
			});
		}
	}
	await expect(
		useCases.getAppointment.execute(asAgent(ctx), id),
	).rejects.toMatchObject({
		code: "human_required",
	});
	expect(agentTools.map(({ name, effect }) => [name, effect])).toEqual([
		["list_appointments", "read"],
		["propose_appointment", "draft"],
	]);
});

test("o próprio banco recusa agente que tente inserir fora de proposta ou alterar", async () => {
	const { id } = await create();
	const db = database.forModule("docket");
	const agent = asAgent(ctx);
	const insert = (status: string, clientId: string | null) =>
		db.run(agent, ({ tx }) =>
			tx.execute(sql`insert into docket.appointments
				(tenant_id, title, kind, status, starts_at, ends_at, all_day, proposed_by_client_id)
				values (${agent.tenantId}, 'x', 'other', ${status}, now(), now() + interval '1 hour', false, ${clientId})`),
		);
	await expect(insert("scheduled", "c")).rejects.toThrow();
	// Proposta sem dizer que veio de agente também não passa.
	await expect(insert("proposed", null)).rejects.toThrow();
	await insert("proposed", "c");
	await expect(
		db.run(agent, ({ tx }) =>
			tx.execute(
				sql`update docket.appointments set status = 'done' where id = ${id}`,
			),
		),
	).rejects.toThrow();
	await db.run(agent, ({ tx }) =>
		tx.execute(sql`delete from docket.appointments`),
	);
	expect((await useCases.getAppointment.execute(ctx, id)).status).toBe(
		"scheduled",
	);
});

test("compromisso de caso sigiloso não liberado não existe para o agente", async () => {
	const sealed = addCase("Guarda sigilosa", { sealed: true });
	const open = addCase("Caso comum");
	await create({ title: "Oitiva sigilosa", caseId: sealed });
	await create({ title: "Audiência comum", caseId: open });
	await create({ title: "Sem caso" });
	const agent = asAgent(ctx);

	const listed = await tool("list_appointments").run(agent, {
		from: "2030-03-01",
		to: "2030-03-31",
	});
	expect(listed).toMatchObject({
		total: 2,
		truncated: false,
		items: [{ title: "Audiência comum", caseTitle: "Caso comum" }, {}],
	});
	expect(JSON.stringify(listed)).not.toMatch(/sigilos/i);
	expect(
		await tool("list_appointments").run(agent, {
			from: "2030-03-01",
			caseId: sealed,
		}),
	).toMatchObject({ total: 0, items: [] });
	expect(
		await useCases.listAppointmentsBetween.execute(agent, {
			from: "2030-03-12",
			to: "2030-03-12",
		}),
	).toHaveLength(2);

	const input = {
		title: "Outra reunião",
		kind: "meeting",
		date: "2030-03-12",
		startTime: "14:00",
	};
	await expect(
		tool("propose_appointment").run(agent, { ...input, caseId: sealed }),
	).rejects.toMatchObject({ code: "not_found" });
	const proposal = (await tool("propose_appointment").run(agent, input)) as {
		id: string;
		conflicts: unknown[];
	};
	expect(proposal.conflicts).toHaveLength(2);
	// A pessoa que vai confirmar enxerga o choque que o agente não viu.
	const { body } = await call("GET", `/appointments/${proposal.id}`);
	expect(body.conflicts).toHaveLength(3);
});

test("a ferramenta de listar usa os próximos 30 dias e limita o período", async () => {
	const soon = addDays(today(), 3);
	await create({
		title: "Em breve",
		when: { allDay: true, startsOn: soon, endsOn: soon },
	});
	await create({ title: "Longe" });
	expect(await tool("list_appointments").run(asAgent(ctx), {})).toMatchObject({
		from: today(),
		total: 1,
		items: [{ title: "Em breve", allDay: true, startsOn: soon, endsOn: soon }],
	});
	await expect(
		tool("list_appointments").run(asAgent(ctx), {
			from: "2030-01-01",
			to: "2030-12-31",
		}),
	).rejects.toThrow(/92 dias/);
});

test("CPF digitado em título, local, nota ou caso sai oculto para o agente", async () => {
	const cpf = "529.982.247-25";
	const { id } = await create({
		title: `Reunião ${cpf}`,
		location: `Casa de ${cpf}`,
		notes: `CPF ${cpf}, processo 5001234-56.2026.8.13.0024`,
		caseId: addCase(`Caso ${cpf}`),
	});
	const agent = asAgent(ctx);
	const range = { from: "2030-03-12", to: "2030-03-12" };
	const listed = await tool("list_appointments").run(agent, range);
	const proposal = await tool("propose_appointment").run(agent, {
		title: "Outra",
		kind: "meeting",
		date: "2030-03-12",
		startTime: "14:00",
	});
	expect(proposal).toMatchObject({ conflicts: [{ id }] });
	const summaries = await useCases.listAppointmentsBetween.execute(
		agent,
		range,
	);
	expect(summaries).toHaveLength(2);
	for (const output of [listed, proposal, summaries]) {
		expect(JSON.stringify(output)).not.toContain(cpf);
	}
	// O número do processo continua legível.
	expect(JSON.stringify(listed)).toContain("5001234-56.2026.8.13.0024");
	expect((await useCases.getAppointment.execute(ctx, id)).title).toBe(
		`Reunião ${cpf}`,
	);
});

test("ano digitado errado é recusado ao agendar, remarcar e propor", async () => {
	const { id } = await create();
	for (const year of ["0202", "1926", "2062"]) {
		const timed = at(
			`${year}-03-12T14:00:00-03:00`,
			`${year}-03-12T15:00:00-03:00`,
		);
		const allDay = {
			allDay: true,
			startsOn: `${year}-03-12`,
			endsOn: `${year}-03-12`,
		};
		for (const when of [timed, allDay]) {
			const created = await call("POST", "/appointments", {
				title: base.title,
				kind: base.kind,
				when,
			});
			expect(created, year).toMatchObject({
				status: 400,
				body: { code: "invalid_input" },
			});
			expect(
				(await call("POST", `/appointments/${id}/reschedule`, { when })).status,
			).toBe(400);
		}
		await expect(
			tool("propose_appointment").run(asAgent(ctx), {
				title: "Reunião",
				kind: "meeting",
				date: `${year}-03-12`,
			}),
		).rejects.toMatchObject({ code: "invalid_input" });
	}
	expect((await useCases.getAppointment.execute(ctx, id)).history).toEqual([]);
	// Consultar um período absurdo não quebra a tela.
	expect(
		(await call("GET", "/appointments?from=0202-01-01&to=2062-12-31")).body
			.total,
	).toBe(1);
});
