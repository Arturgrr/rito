import { randomUUID } from "node:crypto";
import { caseClosed, caseCreated, proceedingRegistered } from "@rito/contracts";
import { asAgent, silentLogger, testContext } from "@rito/module-kit/testing";
import { afterAll, beforeAll, expect, test } from "vitest";
import {
	type CasesTestBed,
	CNJ,
	CNJ_DIGITS,
	createCasesTestBed,
	movementNumber,
} from "../../testing/cases-test-bed.ts";
import { createClientUseCases } from "../clients/index.ts";
import { createCaseUseCases } from "./index.ts";

let bed: CasesTestBed;
let useCases: CasesTestBed["useCases"];
let api: CasesTestBed["api"];
beforeAll(async () => {
	bed = await createCasesTestBed();
	useCases = bed.useCases;
	api = bed.api;
});
afterAll(() => bed?.close());

const notFoundError = expect.objectContaining({ code: "not_found" });

test("um escritório não vê nem altera caso, processo ou andamento de outro", async () => {
	const a = testContext();
	const b = testContext();
	const { caseId, proceedingId } = await bed.caseWithProceeding(a);

	for (const attempt of [
		() => useCases.cases.getCase.execute(b, caseId),
		() => api.require(b, caseId),
		() => useCases.cases.updateCase.execute(b, caseId, { title: "Invadido" }),
		() => useCases.cases.closeCase.execute(b, caseId),
		() => useCases.notes.addCaseNote.execute(b, caseId, "oi"),
		() =>
			useCases.cases.getCaseTimeline.execute(b, caseId, {
				page: 1,
				pageSize: 10,
			}),
		() =>
			useCases.proceedings.updateProceeding.execute(b, proceedingId, {
				sealed: true,
			}),
		() => useCases.proceedings.moveProceeding.execute(b, proceedingId, caseId),
		() => useCases.proceedings.removeProceeding.execute(b, proceedingId),
		() => api.markProceedingSealed(b, proceedingId),
		() =>
			api.appendMovements(b, {
				proceedingId,
				source: "datajud",
				movements: [movementNumber(1)],
			}),
	]) {
		await expect(attempt()).rejects.toEqual(notFoundError);
	}
	expect(await api.getByIds(b, [caseId])).toEqual([]);
	expect(await api.search(b, "revisao", 10)).toEqual([]);
	expect(await api.findProceedingByCnj(b, CNJ)).toBeNull();
	expect(await api.listMonitoredProceedings(b)).toEqual([]);
	// O mesmo processo pode estar nos dois escritórios (cada parte com seu advogado).
	await expect(bed.caseWithProceeding(b)).resolves.toBeDefined();
});

test("do atendimento ao processo: o caso existe antes e o cadastro do número liga o monitoramento", async () => {
	const ctx = testContext();
	const clientId = await bed.addClient(ctx, "Conceição Araújo");
	const created = await useCases.cases.createCase.execute(ctx, {
		title: "Aposentadoria rural",
		area: "social_security",
		clientIds: [clientId, clientId],
	});
	expect(created).toMatchObject({
		status: "prospect",
		clients: [{ id: clientId, name: "Conceição Araújo" }],
		proceedings: [],
	});

	const proceeding = await useCases.proceedings.registerProceeding.execute(
		ctx,
		created.id,
		{
			cnjNumber: CNJ,
		},
	);
	expect(proceeding).toMatchObject({
		cnjNumber: CNJ_DIGITS,
		courtCode: "TRF1",
		monitored: true,
		sealed: false,
	});
	expect((await useCases.cases.getCase.execute(ctx, created.id)).status).toBe(
		"active",
	);
	expect(await api.listMonitoredProceedings(ctx)).toHaveLength(1);
	expect(await api.findProceedingByCnj(ctx, CNJ)).toMatchObject({
		id: proceeding.id,
	});
	expect(await bed.eventsOf(ctx, caseCreated.name)).toHaveLength(1);
	expect(
		(await bed.eventsOf(ctx, proceedingRegistered.name))[0]?.payload,
	).toEqual({
		proceedingId: proceeding.id,
		caseId: created.id,
		cnjNumber: CNJ_DIGITS,
		courtCode: "TRF1",
	});
});

test("cliente precisa existir e não estar arquivado para entrar no caso", async () => {
	const ctx = testContext();
	const active = await bed.addClient(ctx, "Ativa");
	const archived = await bed.addClient(ctx, "Arquivada", true);
	const fromOtherOffice = await bed.addClient(testContext(), "De fora");
	const create = (clientIds: string[]) =>
		useCases.cases.createCase.execute(ctx, {
			title: "Caso",
			area: "civil",
			clientIds,
		});

	for (const id of [archived, fromOtherOffice, randomUUID()]) {
		await expect(create([id])).rejects.toMatchObject({
			code: "invalid_input",
		});
	}
	const { id } = await create([active]);
	expect((await api.listByClient(ctx, active)).map((c) => c.id)).toEqual([id]);
	const other = await bed.addClient(ctx, "Outra");
	expect(
		(await useCases.cases.updateCase.execute(ctx, id, { clientIds: [other] }))
			.clientIds,
	).toEqual([other]);
	expect(
		(await useCases.cases.updateCase.execute(ctx, id, { clientIds: [] }))
			.clientIds,
	).toEqual([]);
});

test("encerrar e reabrir: não repete, não muda de situação por fora e mantém o monitoramento", async () => {
	const ctx = testContext();
	const { caseId } = await bed.caseWithProceeding(ctx);
	const closed = await useCases.cases.closeCase.execute(ctx, caseId);
	expect(closed.status).toBe("closed");
	expect(closed.closedAt).not.toBeNull();
	await expect(
		useCases.cases.closeCase.execute(ctx, caseId),
	).rejects.toMatchObject({
		code: "conflict",
	});
	await expect(
		useCases.cases.updateCase.execute(ctx, caseId, { status: "active" }),
	).rejects.toMatchObject({ code: "conflict" });
	await expect(
		useCases.proceedings.registerProceeding.execute(ctx, caseId, {
			cnjNumber: CNJ,
		}),
	).rejects.toMatchObject({ code: "conflict" });
	expect(await api.listMonitoredProceedings(ctx)).toHaveLength(1);
	expect(await bed.eventsOf(ctx, caseClosed.name)).toHaveLength(1);

	expect(await useCases.cases.reopenCase.execute(ctx, caseId)).toMatchObject({
		status: "active",
		closedAt: null,
	});
	await expect(
		useCases.cases.reopenCase.execute(ctx, caseId),
	).rejects.toMatchObject({
		code: "conflict",
	});
});

test("busca por título, parte contrária, cliente e pedaço do número", async () => {
	const ctx = testContext();
	const clientId = await bed.addClient(ctx, "Conceição Araújo");
	const { id } = await useCases.cases.createCase.execute(ctx, {
		title: "Ação de cobrança",
		area: "civil",
		clientIds: [clientId],
		opposingParty: "Construtora São João",
	});
	await useCases.proceedings.registerProceeding.execute(ctx, id, {
		cnjNumber: CNJ,
	});
	await bed.openCase(ctx, "Inventário");
	for (const query of [
		"cobranca ACAO",
		"sao joao",
		"Conceição",
		"0000832-35",
		CNJ,
	]) {
		expect(
			(await api.search(ctx, query, 10)).map((c) => c.id),
			query,
		).toEqual([id]);
	}
	expect(await api.search(ctx, "%", 10)).toEqual([]);
	const page = await useCases.cases.listCases.execute(ctx, {
		area: "civil",
		page: 1,
		pageSize: 1,
	});
	expect(page).toMatchObject({ total: 1, items: [{ id }] });
});

test("sem o cadastro de clientes o caso ainda abre e ainda é encontrado", async () => {
	const ctx = testContext();
	const clientId = await bed.addClient(ctx, "Conceição");
	const { id } = await useCases.cases.createCase.execute(ctx, {
		title: "Divórcio",
		area: "family",
		clientIds: [clientId],
	});
	const down = () => Promise.reject(new Error("fora do ar"));
	const degraded = createCaseUseCases({
		db: bed.db,
		clients: createClientUseCases({ db: { run: down, runOnce: down } }),
		notes: useCases.notes,
		logger: silentLogger,
	});
	expect((await degraded.getCase.execute(ctx, id)).clients).toEqual([
		{ id: clientId, name: null },
	]);
	expect(await degraded.searchCases.execute(ctx, "divorcio", 5)).toHaveLength(
		1,
	);
});

test("linha do tempo junta anotações e andamentos em ordem, com páginas", async () => {
	const ctx = testContext();
	const { caseId, proceedingId } = await bed.caseWithProceeding(ctx);
	await api.appendMovements(ctx, {
		proceedingId,
		source: "datajud",
		movements: [movementNumber(1), movementNumber(2)],
	});
	await useCases.notes.addCaseNote.execute(
		ctx,
		caseId,
		"Cliente trouxe os documentos.",
	);
	await useCases.notes.addCaseNote.execute(
		asAgent(ctx),
		caseId,
		"Falta o comprovante.",
	);

	const first = await useCases.cases.getCaseTimeline.execute(ctx, caseId, {
		page: 1,
		pageSize: 3,
	});
	expect(first.total).toBe(4);
	expect(first.items).toMatchObject([
		{ kind: "note", body: "Falta o comprovante.", writtenByAi: true },
		{ kind: "note", writtenByAi: false },
		{ kind: "movement", title: "Andamento 2" },
	]);
	const second = await useCases.cases.getCaseTimeline.execute(ctx, caseId, {
		page: 2,
		pageSize: 3,
	});
	expect(second.items).toMatchObject([{ title: "Andamento 1" }]);
});

test("trilha diz qual caso e processo, sem CPF, parte nem teor; erro do banco não leva valor", async () => {
	const ctx = testContext();
	const from = await useCases.cases.createCase.execute(ctx, {
		title: "Guarda 123.456.789-09",
		area: "family",
		opposingParty: "Beltrano",
	});
	// O resumo da trilha tem limite: título enorme não pode impedir a ação.
	const to = await bed.openCase(ctx, "⚖️".repeat(150));
	await useCases.notes.addCaseNote.execute(
		asAgent(ctx),
		from.id,
		"Conversa reservada",
	);
	const { id } = await useCases.proceedings.registerProceeding.execute(
		ctx,
		from.id,
		{
			cnjNumber: CNJ,
		},
	);
	await useCases.proceedings.moveProceeding.execute(ctx, id, to.id);
	await useCases.proceedings.moveProceeding.execute(ctx, id, from.id);
	const trail = JSON.stringify(
		await bed.eventsOf(ctx, "audit.entry_recorded"),
	).replaceAll("\\", "");
	expect(trail).toContain(
		'Agente de IA anotou no caso "Guarda [CPF/CNPJ oculto]".',
	);
	expect(trail).toContain(
		`Processo ${CNJ} movido do caso "Guarda [CPF/CNPJ oculto]" para o caso "⚖️`,
	);
	expect(trail).not.toMatch(/123\.456\.789|Beltrano|reservada/);
	const error: unknown = await bed
		.openCase(ctx, "Fulana\0")
		.catch((reason: unknown) => reason);
	expect(error).toBeInstanceOf(Error);
	expect(
		JSON.stringify(error, Object.getOwnPropertyNames(error)),
	).not.toContain("Fulana");
});
