import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import {
	type ClientSummary,
	type ClientsApi,
	caseClosed,
	caseCreated,
	type Movement,
	movementsAdded,
	proceedingRegistered,
} from "@rito/contracts";
import { createTestDatabase, type TestDatabase } from "@rito/db/testing";
import { notFound, type RequestContext, systemContext } from "@rito/module-kit";
import {
	asAgent,
	createModuleTestApp,
	silentLogger,
	testContext,
} from "@rito/module-kit/testing";
import { afterAll, beforeAll, expect, test } from "vitest";
import { caseTools } from "./agent-tools.ts";
import { type CaseService, createCaseService } from "./core/case-service.ts";
import { casesRoutes } from "./http/routes.ts";
import { casesModule } from "./index.ts";

const CNJ = "0000832-35.2018.4.01.3202";
const OTHER_CNJ = "1234567-79.2024.8.13.0001";
const CNJ_DIGITS = "00008323520184013202";

let database: TestDatabase;
let service: CaseService;
/** Clientes de mentira, por escritório. */
const registry = new Map<string, ClientSummary[]>();
const clients: ClientsApi = {
	getByIds: async (ctx, ids) =>
		(registry.get(ctx.tenantId) ?? []).filter(({ id }) => ids.includes(id)),
	async require(ctx, id) {
		const [found] = await clients.getByIds(ctx, [id]);
		if (!found) throw notFound("Cliente");
		return found;
	},
	getQualification: () => Promise.reject(new Error("não usado")),
	search: async (ctx, query, limit) =>
		(registry.get(ctx.tenantId) ?? [])
			.filter(({ name }) => name.toLowerCase().includes(query.toLowerCase()))
			.slice(0, limit),
};

function addClient(ctx: RequestContext, name: string, archived = false) {
	const client: ClientSummary = {
		id: randomUUID(),
		kind: "person",
		name,
		maskedDocument: null,
		archived,
	};
	registry.set(ctx.tenantId, [...(registry.get(ctx.tenantId) ?? []), client]);
	return client.id;
}

const instance = (clientsApi: ClientsApi = clients) => {
	const service = createCaseService({
		db: database.forModule("cases"),
		clients: clientsApi,
		logger: silentLogger,
	});
	return {
		api: service.api,
		routes: { cases: casesRoutes(service) },
		agentTools: caseTools(service),
	};
};

beforeAll(async () => {
	database = await createTestDatabase([
		{
			database: casesModule.database,
			migrationsFolder: fileURLToPath(
				new URL("../migrations", import.meta.url),
			),
		},
	]);
	service = createCaseService({
		db: database.forModule("cases"),
		clients,
		logger: silentLogger,
	});
});
afterAll(() => database?.close());

const openCase = (ctx: RequestContext, title = "Revisão de benefício") =>
	service.create(ctx, { title, area: "social_security" });

async function caseWithProceeding(ctx: RequestContext, sealed = false) {
	const { id } = await openCase(ctx);
	const proceeding = await service.proceedings.register(ctx, id, {
		cnjNumber: CNJ,
		sealed,
	});
	return { caseId: id, proceedingId: proceeding.id };
}

const movementNumber = (n: number): Movement => ({
	externalId: `mov-${n}`,
	occurredAt: new Date(Date.UTC(2026, 0, 1 + n, 12)).toISOString(),
	code: 60,
	title: `Andamento ${n}`,
	detail: null,
});

const eventsOf = async (ctx: RequestContext, name?: string) =>
	(await database.pendingEvents("cases")).filter(
		(event) =>
			event.tenantId === ctx.tenantId && (!name || event.name === name),
	);

const notFoundError = expect.objectContaining({ code: "not_found" });

test("um escritório não vê nem altera caso, processo ou andamento de outro", async () => {
	const a = testContext();
	const b = testContext();
	const { caseId, proceedingId } = await caseWithProceeding(a);

	for (const attempt of [
		() => service.get(b, caseId),
		() => service.api.require(b, caseId),
		() => service.update(b, caseId, { title: "Invadido" }),
		() => service.close(b, caseId),
		() => service.addNote(b, caseId, "oi"),
		() => service.timeline(b, caseId, { page: 1, pageSize: 10 }),
		() => service.proceedings.update(b, proceedingId, { sealed: true }),
		() => service.proceedings.move(b, proceedingId, caseId),
		() => service.proceedings.remove(b, proceedingId),
		() => service.api.markProceedingSealed(b, proceedingId),
		() =>
			service.api.appendMovements(b, {
				proceedingId,
				source: "datajud",
				movements: [movementNumber(1)],
			}),
	]) {
		await expect(attempt()).rejects.toEqual(notFoundError);
	}
	expect(await service.api.getByIds(b, [caseId])).toEqual([]);
	expect(await service.api.search(b, "revisao", 10)).toEqual([]);
	expect(await service.api.findProceedingByCnj(b, CNJ)).toBeNull();
	expect(await service.api.listMonitoredProceedings(b)).toEqual([]);
	// O mesmo processo pode estar nos dois escritórios (cada parte com seu advogado).
	await expect(caseWithProceeding(b)).resolves.toBeDefined();
});

test("do atendimento ao processo: o caso existe antes e o cadastro do número liga o monitoramento", async () => {
	const ctx = testContext();
	const clientId = addClient(ctx, "Conceição Araújo");
	const created = await service.create(ctx, {
		title: "Aposentadoria rural",
		area: "social_security",
		clientIds: [clientId, clientId],
	});
	expect(created).toMatchObject({
		status: "prospect",
		clients: [{ id: clientId, name: "Conceição Araújo" }],
		proceedings: [],
	});

	const proceeding = await service.proceedings.register(ctx, created.id, {
		cnjNumber: CNJ,
	});
	expect(proceeding).toMatchObject({
		cnjNumber: CNJ_DIGITS,
		courtCode: "TRF1",
		monitored: true,
		sealed: false,
	});
	expect((await service.get(ctx, created.id)).status).toBe("active");
	expect(await service.api.listMonitoredProceedings(ctx)).toHaveLength(1);
	expect(await service.api.findProceedingByCnj(ctx, CNJ)).toMatchObject({
		id: proceeding.id,
	});
	expect(await eventsOf(ctx, caseCreated.name)).toHaveLength(1);
	expect((await eventsOf(ctx, proceedingRegistered.name))[0]?.payload).toEqual({
		proceedingId: proceeding.id,
		caseId: created.id,
		cnjNumber: CNJ_DIGITS,
		courtCode: "TRF1",
	});
});

test("o mesmo processo não entra duas vezes e número errado é recusado", async () => {
	const ctx = testContext();
	const { caseId } = await caseWithProceeding(ctx);
	const other = await openCase(ctx, "Outro caso");
	await expect(
		service.proceedings.register(ctx, other.id, { cnjNumber: CNJ }),
	).rejects.toMatchObject({ code: "conflict", details: { caseId } });
	await expect(
		service.proceedings.register(ctx, other.id, {
			cnjNumber: "0000832-36.2018.4.01.3202",
		}),
	).rejects.toMatchObject({ code: "invalid_input" });
});

test("cliente precisa existir e não estar arquivado para entrar no caso", async () => {
	const ctx = testContext();
	const active = addClient(ctx, "Ativa");
	const archived = addClient(ctx, "Arquivada", true);
	const fromOtherOffice = addClient(testContext(), "De fora");
	const create = (clientIds: string[]) =>
		service.create(ctx, { title: "Caso", area: "civil", clientIds });

	for (const id of [archived, fromOtherOffice, randomUUID()]) {
		await expect(create([id])).rejects.toMatchObject({
			code: "invalid_input",
		});
	}
	const { id } = await create([active]);
	expect(
		(await service.api.listByClient(ctx, active)).map((c) => c.id),
	).toEqual([id]);
	const other = addClient(ctx, "Outra");
	expect(
		(await service.update(ctx, id, { clientIds: [other] })).clientIds,
	).toEqual([other]);
	expect((await service.update(ctx, id, { clientIds: [] })).clientIds).toEqual(
		[],
	);
});

test("encerrar e reabrir: não repete, não muda de situação por fora e mantém o monitoramento", async () => {
	const ctx = testContext();
	const { caseId } = await caseWithProceeding(ctx);
	const closed = await service.close(ctx, caseId);
	expect(closed.status).toBe("closed");
	expect(closed.closedAt).not.toBeNull();
	await expect(service.close(ctx, caseId)).rejects.toMatchObject({
		code: "conflict",
	});
	await expect(
		service.update(ctx, caseId, { status: "active" }),
	).rejects.toMatchObject({ code: "conflict" });
	await expect(
		service.proceedings.register(ctx, caseId, { cnjNumber: CNJ }),
	).rejects.toMatchObject({ code: "conflict" });
	expect(await service.api.listMonitoredProceedings(ctx)).toHaveLength(1);
	expect(await eventsOf(ctx, caseClosed.name)).toHaveLength(1);

	expect(await service.reopen(ctx, caseId)).toMatchObject({
		status: "active",
		closedAt: null,
	});
	await expect(service.reopen(ctx, caseId)).rejects.toMatchObject({
		code: "conflict",
	});
});

test("busca por título, parte contrária, cliente e pedaço do número", async () => {
	const ctx = testContext();
	const clientId = addClient(ctx, "Conceição Araújo");
	const { id } = await service.create(ctx, {
		title: "Ação de cobrança",
		area: "civil",
		clientIds: [clientId],
		opposingParty: "Construtora São João",
	});
	await service.proceedings.register(ctx, id, { cnjNumber: CNJ });
	await openCase(ctx, "Inventário");
	for (const query of [
		"cobranca ACAO",
		"sao joao",
		"Conceição",
		"0000832-35",
		CNJ,
	]) {
		expect(
			(await service.api.search(ctx, query, 10)).map((c) => c.id),
			query,
		).toEqual([id]);
	}
	expect(await service.api.search(ctx, "%", 10)).toEqual([]);
	const page = await service.list(ctx, { area: "civil", page: 1, pageSize: 1 });
	expect(page).toMatchObject({ total: 1, items: [{ id }] });
});

test("sem o cadastro de clientes o caso ainda abre e ainda é encontrado", async () => {
	const ctx = testContext();
	const clientId = addClient(ctx, "Conceição");
	const { id } = await service.create(ctx, {
		title: "Divórcio",
		area: "family",
		clientIds: [clientId],
	});
	const down = () => Promise.reject(new Error("fora do ar"));
	const degraded = createCaseService({
		db: database.forModule("cases"),
		clients: {
			getByIds: down,
			require: down,
			getQualification: down,
			search: down,
		},
		logger: silentLogger,
	});
	expect((await degraded.get(ctx, id)).clients).toEqual([
		{ id: clientId, name: null },
	]);
	expect(await degraded.api.search(ctx, "divorcio", 5)).toHaveLength(1);
});

test("andamentos: gravação simultânea e repetida não duplica e avisa uma vez por novidade", async () => {
	const ctx = testContext();
	const { proceedingId, caseId } = await caseWithProceeding(ctx);
	const system = systemContext(ctx.tenantId, "datajud-sync");
	const batch = Array.from({ length: 30 }, (_, n) => movementNumber(n));
	const append = (
		movements: Movement[],
		source: "datajud" | "pje" = "datajud",
	) => service.api.appendMovements(system, { proceedingId, source, movements });

	const results = await Promise.all([
		append(batch),
		append([...batch].reverse()),
		append([...batch, ...batch]),
		append(batch.slice(10)),
	]);
	expect(results.reduce((sum, { added }) => sum + added, 0)).toBe(30);
	const page = await service.proceedings.listMovements(ctx, proceedingId, {
		page: 1,
		pageSize: 5,
	});
	expect(page.total).toBe(30);
	expect(page.items[0]?.title).toBe("Andamento 29");

	const events = await eventsOf(ctx, movementsAdded.name);
	expect(events).toHaveLength(1);
	expect(events[0]?.payload).toMatchObject({
		caseId,
		count: 30,
		latestTitle: "Andamento 29",
		latestOn: "2026-01-30",
	});
	expect(await append(batch)).toEqual({ added: 0 });
	expect(await append([])).toEqual({ added: 0 });
	expect(await eventsOf(ctx, movementsAdded.name)).toHaveLength(1);
	// O mesmo código vindo de outra origem é outro registro.
	expect(await append([movementNumber(1)], "pje")).toEqual({ added: 1 });
});

test("andamento: lote grande, caractere nulo e dia do último pelo fuso de São Paulo", async () => {
	const ctx = testContext();
	const { proceedingId } = await caseWithProceeding(ctx);
	const many = Array.from({ length: 2500 }, (_, n) => ({
		...movementNumber(0),
		externalId: `lote-${n}`,
	}));
	many.push({
		...movementNumber(0),
		externalId: "ultimo",
		title: "Texto\0 do PDF",
		occurredAt: "2026-06-02T01:00:00Z",
	});
	expect(
		await service.api.appendMovements(ctx, {
			proceedingId,
			source: "eproc",
			movements: many,
		}),
	).toEqual({ added: 2501 });
	expect((await eventsOf(ctx, movementsAdded.name))[0]?.payload).toMatchObject({
		latestTitle: "Texto do PDF",
		latestOn: "2026-06-01",
	});
});

test("linha do tempo junta anotações e andamentos em ordem, com páginas", async () => {
	const ctx = testContext();
	const { caseId, proceedingId } = await caseWithProceeding(ctx);
	await service.api.appendMovements(ctx, {
		proceedingId,
		source: "datajud",
		movements: [movementNumber(1), movementNumber(2)],
	});
	await service.addNote(ctx, caseId, "Cliente trouxe os documentos.");
	await service.addNote(asAgent(ctx), caseId, "Falta o comprovante.");

	const first = await service.timeline(ctx, caseId, { page: 1, pageSize: 3 });
	expect(first.total).toBe(4);
	expect(first.items).toMatchObject([
		{ kind: "note", body: "Falta o comprovante.", writtenByAi: true },
		{ kind: "note", writtenByAi: false },
		{ kind: "movement", title: "Andamento 2" },
	]);
	const second = await service.timeline(ctx, caseId, { page: 2, pageSize: 3 });
	expect(second.items).toMatchObject([{ title: "Andamento 1" }]);
});

test("agente não executa nenhuma ação crítica", async () => {
	const ctx = testContext();
	const agent = asAgent(ctx);
	const { caseId, proceedingId } = await caseWithProceeding(ctx);
	const forbidden = [
		() => openCase(agent),
		() => service.update(agent, caseId, { title: "Outro título" }),
		() => service.close(agent, caseId),
		() => service.reopen(agent, caseId),
		() => service.setAgentAccess(agent, caseId, true),
		() => service.proceedings.register(agent, caseId, { cnjNumber: CNJ }),
		() => service.proceedings.update(agent, proceedingId, { monitored: false }),
		() => service.proceedings.move(agent, proceedingId, caseId),
		() => service.proceedings.remove(agent, proceedingId),
		() => service.api.markProceedingSealed(agent, proceedingId),
		() =>
			service.proceedings.addManualMovement(agent, proceedingId, {
				occurredAt: "2026-01-01T12:00:00Z",
				title: "Inventado",
				detail: null,
			}),
		() =>
			service.api.appendMovements(agent, {
				proceedingId,
				source: "datajud",
				movements: [movementNumber(1)],
			}),
	];
	for (const attempt of forbidden) {
		await expect(attempt()).rejects.toMatchObject({ code: "human_required" });
	}
	expect(await service.get(ctx, caseId)).toMatchObject({
		title: "Revisão de benefício",
		status: "active",
		proceedings: [{ monitored: true }],
	});
});

/** Tudo o que um agente consegue tentar para chegar num caso. `true` = achou em todas; `false` = em nenhuma. */
async function agentSees(
	ctx: RequestContext,
	{ caseId, proceedingId }: { caseId: string; proceedingId: string },
	clientId: string,
): Promise<boolean> {
	const agent = asAgent(ctx);
	const { api, agentTools } = instance();
	const tool = (name: string, input: unknown) =>
		agentTools.find((item) => item.name === name)?.run(agent, input);
	const reached = (attempt: Promise<unknown> | undefined) =>
		Promise.resolve(attempt).then(
			() => true,
			(error: unknown) => {
				expect(error).toEqual(notFoundError);
				return false;
			},
		);
	const listed = await service.list(agent, { page: 1, pageSize: 10 });
	expect(listed.total).toBe(listed.items.length);
	const text = JSON.stringify(await tool("search_cases", { query: "Revisao" }));
	const seen = [
		(await api.getByIds(agent, [caseId])).length === 1,
		(await api.search(agent, "revisao", 10)).length === 1,
		(await api.search(agent, CNJ, 10)).length === 1,
		(await api.listByClient(agent, clientId)).length === 1,
		(await api.findProceedingByCnj(agent, CNJ)) !== null,
		(await api.listMonitoredProceedings(agent)).length === 1,
		listed.total === 1,
		text.includes(caseId),
		await reached(api.require(agent, caseId)),
		await reached(service.recentNotes(agent, caseId, 5)),
		await reached(
			service.proceedings.listMovements(agent, proceedingId, {
				page: 1,
				pageSize: 5,
			}),
		),
		await reached(tool("get_case", { caseId })),
		await reached(tool("list_case_movements", { caseId })),
		await reached(tool("add_case_note", { caseId, body: "Nota da IA" })),
	];
	expect(new Set(seen).size, JSON.stringify(seen)).toBe(1);
	return seen[0] === true;
}

test("segredo de justiça some para o agente até uma pessoa liberar, também quando surge depois", async () => {
	const ctx = testContext();
	const clientId = addClient(ctx, "Conceição");
	const ids = await caseWithProceeding(ctx);
	await service.update(ctx, ids.caseId, { clientIds: [clientId] });
	const sees = () => agentSees(ctx, ids, clientId);
	const { proceedings } = service;
	expect(await sees()).toBe(true);

	// "Liberar" sem segredo não vale como liberação antecipada.
	await service.setAgentAccess(ctx, ids.caseId, true);
	await proceedings.update(ctx, ids.proceedingId, { sealed: true });
	expect(await sees()).toBe(false);
	expect((await service.get(ctx, ids.caseId)).visibleToAgents).toBe(false);

	await service.setAgentAccess(ctx, ids.caseId, true);
	expect(await sees()).toBe(true);
	// Mexer em outro campo não derruba a liberação.
	await proceedings.update(ctx, ids.proceedingId, {
		sealed: true,
		courtUnit: "1ª Vara",
	});
	expect(await sees()).toBe(true);

	// Segredo retirado e decretado de novo pede nova liberação.
	await proceedings.update(ctx, ids.proceedingId, { sealed: false });
	await proceedings.update(ctx, ids.proceedingId, { sealed: true });
	expect(await sees()).toBe(false);

	await service.setAgentAccess(ctx, ids.caseId, true);
	await service.setAgentAccess(ctx, ids.caseId, false);
	expect(await sees()).toBe(false);
	// Bloqueio feito pela pessoa continua mesmo sem segredo.
	await proceedings.update(ctx, ids.proceedingId, { sealed: false });
	expect(await sees()).toBe(false);
	await service.setAgentAccess(ctx, ids.caseId, true);
	expect(await sees()).toBe(true);
});

test("um segundo processo em segredo derruba a liberação dada ao primeiro", async () => {
	const ctx = testContext();
	const { caseId } = await caseWithProceeding(ctx, true);
	await service.setAgentAccess(ctx, caseId, true);
	expect(await service.api.getByIds(asAgent(ctx), [caseId])).toHaveLength(1);
	await service.proceedings.register(ctx, caseId, {
		cnjNumber: OTHER_CNJ,
		sealed: true,
	});
	expect(await service.api.getByIds(asAgent(ctx), [caseId])).toEqual([]);
});

test("segredo indicado pelo tribunal cancela a liberação uma vez e respeita a decisão seguinte", async () => {
	const ctx = testContext();
	const agent = asAgent(ctx);
	const system = systemContext(ctx.tenantId, "datajud-sync");
	const { caseId, proceedingId } = await caseWithProceeding(ctx, true);
	const other = await service.proceedings.register(ctx, caseId, {
		cnjNumber: OTHER_CNJ,
	});
	const seen = async () =>
		(await service.api.getByIds(agent, [caseId])).length === 1;
	await service.setAgentAccess(ctx, caseId, true);
	expect(await seen()).toBe(true);

	await Promise.all([
		service.api.markProceedingSealed(system, other.id),
		service.api.markProceedingSealed(system, other.id),
	]);
	expect(await seen()).toBe(false);
	expect(
		JSON.stringify(await eventsOf(ctx)).match(/proceeding\.sealed/g),
	).toHaveLength(1);

	// A consulta seguinte ao tribunal repete a indicação, e isso não desfaz a liberação.
	await service.setAgentAccess(ctx, caseId, true);
	await service.api.markProceedingSealed(system, other.id);
	await service.api.markProceedingSealed(system, proceedingId);
	expect(await seen()).toBe(true);
	await expect(
		service.api.markProceedingSealed(system, randomUUID()),
	).rejects.toEqual(notFoundError);
});

test("mover o processo leva os andamentos e avisa os outros módulos", async () => {
	const ctx = testContext();
	const { caseId, proceedingId } = await caseWithProceeding(ctx);
	await service.api.appendMovements(ctx, {
		proceedingId,
		source: "datajud",
		movements: [movementNumber(1)],
	});
	const right = await openCase(ctx, "Caso certo");
	const { proceedings } = service;
	await proceedings.move(ctx, proceedingId, right.id);

	expect(await service.get(ctx, right.id)).toMatchObject({
		status: "active",
		proceedings: [{ id: proceedingId, caseId: right.id }],
	});
	expect((await service.get(ctx, caseId)).proceedings).toEqual([]);
	expect(
		(await service.timeline(ctx, right.id, { page: 1, pageSize: 5 })).total,
	).toBe(1);
	expect(
		(await eventsOf(ctx, proceedingRegistered.name)).map((e) => e.payload),
	).toMatchObject([{ caseId }, { proceedingId, caseId: right.id }]);

	await expect(
		proceedings.move(ctx, proceedingId, right.id),
	).rejects.toMatchObject({ code: "conflict" });
	await expect(
		proceedings.move(ctx, proceedingId, randomUUID()),
	).rejects.toEqual(notFoundError);
	await service.close(ctx, caseId);
	await expect(
		proceedings.move(ctx, proceedingId, caseId),
	).rejects.toMatchObject({ code: "conflict" });
});

test("mover processo em segredo derruba a liberação do destino e não expõe a origem", async () => {
	const ctx = testContext();
	const agent = asAgent(ctx);
	const { caseId, proceedingId } = await caseWithProceeding(ctx, true);
	const target = await openCase(ctx, "Destino");
	await service.proceedings.register(ctx, target.id, {
		cnjNumber: OTHER_CNJ,
		sealed: true,
	});
	await service.setAgentAccess(ctx, target.id, true);
	expect(await service.api.getByIds(agent, [target.id])).toHaveLength(1);

	await service.proceedings.move(ctx, proceedingId, target.id);
	expect(await service.api.getByIds(agent, [caseId, target.id])).toEqual([]);
	await service.setAgentAccess(ctx, caseId, true);
	expect(await service.api.getByIds(agent, [caseId])).toHaveLength(1);
});

test("mudanças cruzadas ao mesmo tempo não travam uma à outra", async () => {
	const ctx = testContext();
	const a = await caseWithProceeding(ctx);
	const b = await openCase(ctx, "Outro");
	const second = await service.proceedings.register(ctx, b.id, {
		cnjNumber: OTHER_CNJ,
	});
	await Promise.all([
		service.proceedings.move(ctx, a.proceedingId, b.id),
		service.proceedings.move(ctx, second.id, a.caseId),
		service.proceedings.update(ctx, second.id, { sealed: true }),
		service.setAgentAccess(ctx, a.caseId, true),
	]);
	expect((await service.get(ctx, a.caseId)).proceedings).toMatchObject([
		{ id: second.id, sealed: true },
	]);
	expect((await service.get(ctx, b.id)).proceedings).toMatchObject([
		{ id: a.proceedingId },
	]);
});

test("remove cadastro errado só sem andamentos, e o número fica livre", async () => {
	const ctx = testContext();
	const { caseId, proceedingId } = await caseWithProceeding(ctx);
	await service.proceedings.remove(ctx, proceedingId);
	expect(await service.api.findProceedingByCnj(ctx, CNJ)).toBeNull();
	const again = await service.proceedings.register(ctx, caseId, {
		cnjNumber: CNJ,
	});

	// Andamento chegando na mesma hora: ou ele é gravado, ou o processo sai; nunca os dois.
	const [removed, appended] = await Promise.allSettled([
		service.proceedings.remove(ctx, again.id),
		service.api.appendMovements(ctx, {
			proceedingId: again.id,
			source: "datajud",
			movements: [movementNumber(1)],
		}),
	]);
	expect([removed.status, appended.status].sort()).toEqual([
		"fulfilled",
		"rejected",
	]);

	const kept = await service.proceedings.register(ctx, caseId, {
		cnjNumber: OTHER_CNJ,
	});
	await service.api.appendMovements(ctx, {
		proceedingId: kept.id,
		source: "datajud",
		movements: [movementNumber(1)],
	});
	await expect(service.proceedings.remove(ctx, kept.id)).rejects.toMatchObject({
		code: "conflict",
	});
	expect(
		await service.proceedings.update(ctx, kept.id, { monitored: false }),
	).toMatchObject({ monitored: false });
});

test("liberar e decretar segredo ao mesmo tempo nunca deixa segredo novo exposto", async () => {
	for (let round = 0; round < 10; round++) {
		const ctx = testContext();
		const { caseId, proceedingId } = await caseWithProceeding(ctx);
		await Promise.all([
			service.proceedings.update(ctx, proceedingId, { sealed: true }),
			service.setAgentAccess(ctx, caseId, true),
		]);
		const after = await service.get(ctx, caseId);
		const audit = (await eventsOf(ctx))
			.map((event) => JSON.stringify(event.payload))
			.some((text) => text.includes("mesmo com segredo de justiça"));
		// Só fica visível se a pessoa liberou já com o segredo registrado.
		expect(after.visibleToAgents).toBe(audit);
	}
});

test("agente recebe CPF oculto em todo texto livre, cortado e sem descobrir por tentativa", async () => {
	const ctx = testContext();
	const agent = asAgent(ctx);
	const { id } = await service.create(ctx, {
		title: "Cobrança contra JOAO LIMA 12345678909",
		area: "civil",
		opposingParty: "João Lima, CPF 123.456.789-09",
		description: `CPF 123.456.789-09. ${"x".repeat(9000)}`,
		urgencyNotes: "Documento 12345678909",
	});
	await service.addNote(ctx, id, "RG e CPF 123.456.789-09 conferidos");
	const proceeding = await service.proceedings.register(ctx, id, {
		cnjNumber: CNJ,
	});
	await service.api.appendMovements(ctx, {
		proceedingId: proceeding.id,
		source: "pje",
		movements: [
			{ ...movementNumber(1), detail: "Intimado o CPF 123.456.789-09" },
		],
	});
	const { agentTools, api } = instance();
	const tool = (name: string, input: unknown) =>
		agentTools.find((item) => item.name === name)?.run(agent, input);
	const answers = JSON.stringify([
		await tool("search_cases", { query: "joao lima" }),
		await tool("get_case", { caseId: id }),
		await tool("list_case_movements", { caseId: id }),
		await api.require(agent, id),
	]);
	expect(answers).not.toMatch(/123\.?456\.?789/);
	expect(answers).toContain("[CPF/CNPJ oculto]");
	expect(answers).toContain(CNJ_DIGITS);
	expect(answers).toContain("[cortado]");
	expect(answers.length).toBeLessThan(12_000);
	expect(await api.search(agent, "12345", 10)).toEqual([]);
	// A pessoa continua vendo o texto inteiro.
	expect((await service.get(ctx, id)).opposingParty).toContain(
		"123.456.789-09",
	);
});

test("trilha diz qual caso e processo, sem CPF, parte nem teor; erro do banco não leva valor", async () => {
	const ctx = testContext();
	const from = await service.create(ctx, {
		title: "Guarda 123.456.789-09",
		area: "family",
		opposingParty: "Beltrano",
	});
	// O resumo da trilha tem limite: título enorme não pode impedir a ação.
	const to = await openCase(ctx, "⚖️".repeat(150));
	await service.addNote(asAgent(ctx), from.id, "Conversa reservada");
	const { id } = await service.proceedings.register(ctx, from.id, {
		cnjNumber: CNJ,
	});
	await service.proceedings.move(ctx, id, to.id);
	await service.proceedings.move(ctx, id, from.id);
	const trail = JSON.stringify(
		await eventsOf(ctx, "audit.entry_recorded"),
	).replaceAll("\\", "");
	expect(trail).toContain(
		'Agente de IA anotou no caso "Guarda [CPF/CNPJ oculto]".',
	);
	expect(trail).toContain(
		`Processo ${CNJ} movido do caso "Guarda [CPF/CNPJ oculto]" para o caso "⚖️`,
	);
	expect(trail).not.toMatch(/123\.456\.789|Beltrano|reservada/);
	const error: unknown = await openCase(ctx, "Fulana\0").catch(
		(reason: unknown) => reason,
	);
	expect(error).toBeInstanceOf(Error);
	expect(
		JSON.stringify(error, Object.getOwnPropertyNames(error)),
	).not.toContain("Fulana");
});

test("rotas: caminho completo do caso", async () => {
	const ctx = testContext();
	const app = await createModuleTestApp(instance().routes.cases, () => ctx);
	const clientId = addClient(ctx, "Conceição");
	const created = await app.inject({
		method: "POST",
		url: "/",
		payload: {
			title: "Horas extras",
			area: "labor",
			clientIds: [clientId],
			urgencyNotes: "",
		},
	});
	expect(created.statusCode).toBe(201);
	const { id } = created.json();
	expect(created.json()).toMatchObject({
		urgencyNotes: null,
		agentAccess: "default",
	});

	const registered = await app.inject({
		method: "POST",
		url: `/${id}/proceedings`,
		payload: { cnjNumber: CNJ, instance: "first" },
	});
	expect(registered.statusCode).toBe(201);
	const proceedingUrl = `/proceedings/${registered.json().id}`;
	const sealed = await app.inject({
		method: "PATCH",
		url: proceedingUrl,
		payload: { sealed: true },
	});
	expect(sealed.json()).toMatchObject({ sealed: true, instance: "first" });
	expect(
		(
			await app.inject({
				method: "POST",
				url: `${proceedingUrl}/movements`,
				payload: {
					occurredAt: "2026-03-10T09:00:00-03:00",
					title: "Audiência",
				},
			})
		).statusCode,
	).toBe(204);
	expect((await app.inject(`${proceedingUrl}/movements`)).json()).toMatchObject(
		{ total: 1, items: [{ source: "manual" }] },
	);
	expect(
		(
			await app.inject({
				method: "POST",
				url: `/${id}/notes`,
				payload: { body: "Ligar para a cliente" },
			})
		).statusCode,
	).toBe(201);
	expect((await app.inject(`/${id}/timeline`)).json()).toMatchObject({
		total: 2,
		items: [{ kind: "note" }, { kind: "movement", title: "Audiência" }],
	});
	const released = await app.inject({
		method: "PUT",
		url: `/${id}/agent-access`,
		payload: { allowed: true },
	});
	expect(released.json()).toMatchObject({
		agentAccess: "released",
		visibleToAgents: true,
	});
	const patched = await app.inject({
		method: "PATCH",
		url: `/${id}`,
		payload: { status: "suspended" },
	});
	expect(patched.json()).toMatchObject({
		status: "suspended",
		title: "Horas extras",
		clientIds: [clientId],
	});
	for (const [action, status] of [
		["close", "closed"],
		["reopen", "active"],
	]) {
		const response = await app.inject({
			method: "POST",
			url: `/${id}/${action}`,
		});
		expect(response.json()).toMatchObject({ status });
	}
	expect(
		(await app.inject(`/?q=horas&clientId=${clientId}`)).json(),
	).toMatchObject({
		total: 1,
		items: [{ id, clients: [{ name: "Conceição" }] }],
	});
	expect((await app.inject(`/${id}`)).statusCode).toBe(200);
});

test("rotas: move e remove processo cadastrado errado", async () => {
	const ctx = testContext();
	const app = await createModuleTestApp(instance().routes.cases, () => ctx);
	const { proceedingId } = await caseWithProceeding(ctx);
	const right = await openCase(ctx, "Caso certo");
	const url = `/proceedings/${proceedingId}`;
	const move = (caseId: string) =>
		app.inject({ method: "POST", url: `${url}/move`, payload: { caseId } });
	expect((await move("x")).statusCode).toBe(400);
	expect((await move(right.id)).json()).toMatchObject({ caseId: right.id });
	expect((await app.inject({ method: "DELETE", url })).statusCode).toBe(204);
	expect((await app.inject({ method: "DELETE", url })).statusCode).toBe(404);
});

test("rotas: entrada inválida devolve 400 com o campo", async () => {
	const ctx = testContext();
	const app = await createModuleTestApp(instance().routes.cases, () => ctx);
	const { id } = await openCase(ctx);
	const post = (url: string, payload: Record<string, unknown>) =>
		app.inject({ method: "POST", url, payload });

	expect((await post("/", { title: "Caso", area: "x" })).statusCode).toBe(400);
	expect(
		(await post("/", { title: "Caso", area: "civil", status: "closed" }))
			.statusCode,
	).toBe(400);
	const wrong = await post(`/${id}/proceedings`, {
		cnjNumber: "0000832-36.2018.4.01.3202",
	});
	expect(wrong.statusCode).toBe(400);
	expect(wrong.json()).toMatchObject({
		code: "invalid_input",
		details: { fields: [{ path: "/cnjNumber" }] },
	});
	expect((await app.inject(`/${randomUUID()}`)).statusCode).toBe(404);
});
