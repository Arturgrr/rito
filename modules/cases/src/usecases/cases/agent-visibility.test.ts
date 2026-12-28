import { randomUUID } from "node:crypto";
import { type RequestContext, systemContext } from "@rito/module-kit";
import { asAgent, testContext } from "@rito/module-kit/testing";
import { afterAll, beforeAll, expect, test } from "vitest";
import {
	type CasesTestBed,
	CNJ,
	CNJ_DIGITS,
	createCasesTestBed,
	movementNumber,
	OTHER_CNJ,
} from "../../testing/cases-test-bed.ts";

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

test("agente não executa nenhuma ação crítica", async () => {
	const ctx = testContext();
	const agent = asAgent(ctx);
	const { caseId, proceedingId } = await bed.caseWithProceeding(ctx);
	const forbidden = [
		() => bed.openCase(agent),
		() =>
			useCases.cases.updateCase.execute(agent, caseId, {
				title: "Outro título",
			}),
		() => useCases.cases.closeCase.execute(agent, caseId),
		() => useCases.cases.reopenCase.execute(agent, caseId),
		() => useCases.cases.setCaseAgentAccess.execute(agent, caseId, true),
		() =>
			useCases.proceedings.registerProceeding.execute(agent, caseId, {
				cnjNumber: CNJ,
			}),
		() =>
			useCases.proceedings.updateProceeding.execute(agent, proceedingId, {
				monitored: false,
			}),
		() =>
			useCases.proceedings.moveProceeding.execute(agent, proceedingId, caseId),
		() => useCases.proceedings.removeProceeding.execute(agent, proceedingId),
		() => api.markProceedingSealed(agent, proceedingId),
		() =>
			useCases.movements.addManualMovement.execute(agent, proceedingId, {
				occurredAt: "2026-01-01T12:00:00Z",
				title: "Inventado",
				detail: null,
			}),
		() =>
			api.appendMovements(agent, {
				proceedingId,
				source: "datajud",
				movements: [movementNumber(1)],
			}),
	];
	for (const attempt of forbidden) {
		await expect(attempt()).rejects.toMatchObject({ code: "human_required" });
	}
	expect(await useCases.cases.getCase.execute(ctx, caseId)).toMatchObject({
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
	const tool = (name: string, input: unknown) =>
		bed.agentTools.find((item) => item.name === name)?.run(agent, input);
	const reached = (attempt: Promise<unknown> | undefined) =>
		Promise.resolve(attempt).then(
			() => true,
			(error: unknown) => {
				expect(error).toEqual(notFoundError);
				return false;
			},
		);
	const listed = await useCases.cases.listCases.execute(agent, {
		page: 1,
		pageSize: 10,
	});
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
		await reached(useCases.notes.listRecentCaseNotes.execute(agent, caseId, 5)),
		await reached(
			useCases.movements.listProceedingMovements.execute(agent, proceedingId, {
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
	const clientId = await bed.addClient(ctx, "Conceição");
	const ids = await bed.caseWithProceeding(ctx);
	await useCases.cases.updateCase.execute(ctx, ids.caseId, {
		clientIds: [clientId],
	});
	const sees = () => agentSees(ctx, ids, clientId);
	expect(await sees()).toBe(true);

	// "Liberar" sem segredo não vale como liberação antecipada.
	await useCases.cases.setCaseAgentAccess.execute(ctx, ids.caseId, true);
	await useCases.proceedings.updateProceeding.execute(ctx, ids.proceedingId, {
		sealed: true,
	});
	expect(await sees()).toBe(false);
	expect(
		(await useCases.cases.getCase.execute(ctx, ids.caseId)).visibleToAgents,
	).toBe(false);

	await useCases.cases.setCaseAgentAccess.execute(ctx, ids.caseId, true);
	expect(await sees()).toBe(true);
	// Mexer em outro campo não derruba a liberação.
	await useCases.proceedings.updateProceeding.execute(ctx, ids.proceedingId, {
		sealed: true,
		courtUnit: "1ª Vara",
	});
	expect(await sees()).toBe(true);

	// Segredo retirado e decretado de novo pede nova liberação.
	await useCases.proceedings.updateProceeding.execute(ctx, ids.proceedingId, {
		sealed: false,
	});
	await useCases.proceedings.updateProceeding.execute(ctx, ids.proceedingId, {
		sealed: true,
	});
	expect(await sees()).toBe(false);

	await useCases.cases.setCaseAgentAccess.execute(ctx, ids.caseId, true);
	await useCases.cases.setCaseAgentAccess.execute(ctx, ids.caseId, false);
	expect(await sees()).toBe(false);
	// Bloqueio feito pela pessoa continua mesmo sem segredo.
	await useCases.proceedings.updateProceeding.execute(ctx, ids.proceedingId, {
		sealed: false,
	});
	expect(await sees()).toBe(false);
	await useCases.cases.setCaseAgentAccess.execute(ctx, ids.caseId, true);
	expect(await sees()).toBe(true);
});

test("um segundo processo em segredo derruba a liberação dada ao primeiro", async () => {
	const ctx = testContext();
	const { caseId } = await bed.caseWithProceeding(ctx, true);
	await useCases.cases.setCaseAgentAccess.execute(ctx, caseId, true);
	expect(await api.getByIds(asAgent(ctx), [caseId])).toHaveLength(1);
	await useCases.proceedings.registerProceeding.execute(ctx, caseId, {
		cnjNumber: OTHER_CNJ,
		sealed: true,
	});
	expect(await api.getByIds(asAgent(ctx), [caseId])).toEqual([]);
});

test("segredo indicado pelo tribunal cancela a liberação uma vez e respeita a decisão seguinte", async () => {
	const ctx = testContext();
	const agent = asAgent(ctx);
	const system = systemContext(ctx.tenantId, "datajud-sync");
	const { caseId, proceedingId } = await bed.caseWithProceeding(ctx, true);
	const other = await useCases.proceedings.registerProceeding.execute(
		ctx,
		caseId,
		{
			cnjNumber: OTHER_CNJ,
		},
	);
	const seen = async () => (await api.getByIds(agent, [caseId])).length === 1;
	await useCases.cases.setCaseAgentAccess.execute(ctx, caseId, true);
	expect(await seen()).toBe(true);

	await Promise.all([
		api.markProceedingSealed(system, other.id),
		api.markProceedingSealed(system, other.id),
	]);
	expect(await seen()).toBe(false);
	expect(
		JSON.stringify(await bed.eventsOf(ctx)).match(/proceeding\.sealed/g),
	).toHaveLength(1);

	// A consulta seguinte ao tribunal repete a indicação, e isso não desfaz a liberação.
	await useCases.cases.setCaseAgentAccess.execute(ctx, caseId, true);
	await api.markProceedingSealed(system, other.id);
	await api.markProceedingSealed(system, proceedingId);
	expect(await seen()).toBe(true);
	await expect(api.markProceedingSealed(system, randomUUID())).rejects.toEqual(
		notFoundError,
	);
});

test("mover processo em segredo derruba a liberação do destino e não expõe a origem", async () => {
	const ctx = testContext();
	const agent = asAgent(ctx);
	const { caseId, proceedingId } = await bed.caseWithProceeding(ctx, true);
	const target = await bed.openCase(ctx, "Destino");
	await useCases.proceedings.registerProceeding.execute(ctx, target.id, {
		cnjNumber: OTHER_CNJ,
		sealed: true,
	});
	await useCases.cases.setCaseAgentAccess.execute(ctx, target.id, true);
	expect(await api.getByIds(agent, [target.id])).toHaveLength(1);

	await useCases.proceedings.moveProceeding.execute(
		ctx,
		proceedingId,
		target.id,
	);
	expect(await api.getByIds(agent, [caseId, target.id])).toEqual([]);
	await useCases.cases.setCaseAgentAccess.execute(ctx, caseId, true);
	expect(await api.getByIds(agent, [caseId])).toHaveLength(1);
});

test("liberar e decretar segredo ao mesmo tempo nunca deixa segredo novo exposto", async () => {
	for (let round = 0; round < 10; round++) {
		const ctx = testContext();
		const { caseId, proceedingId } = await bed.caseWithProceeding(ctx);
		await Promise.all([
			useCases.proceedings.updateProceeding.execute(ctx, proceedingId, {
				sealed: true,
			}),
			useCases.cases.setCaseAgentAccess.execute(ctx, caseId, true),
		]);
		const after = await useCases.cases.getCase.execute(ctx, caseId);
		const audit = (await bed.eventsOf(ctx))
			.map((event) => JSON.stringify(event.payload))
			.some((text) => text.includes("mesmo com segredo de justiça"));
		// Só fica visível se a pessoa liberou já com o segredo registrado.
		expect(after.visibleToAgents).toBe(audit);
	}
});

test("agente recebe CPF oculto em todo texto livre, cortado e sem descobrir por tentativa", async () => {
	const ctx = testContext();
	const agent = asAgent(ctx);
	const { id } = await useCases.cases.createCase.execute(ctx, {
		title: "Cobrança contra JOAO LIMA 12345678909",
		area: "civil",
		opposingParty: "João Lima, CPF 123.456.789-09",
		description: `CPF 123.456.789-09. ${"x".repeat(9000)}`,
		urgencyNotes: "Documento 12345678909",
	});
	await useCases.notes.addCaseNote.execute(
		ctx,
		id,
		"RG e CPF 123.456.789-09 conferidos",
	);
	const proceeding = await useCases.proceedings.registerProceeding.execute(
		ctx,
		id,
		{
			cnjNumber: CNJ,
		},
	);
	await api.appendMovements(ctx, {
		proceedingId: proceeding.id,
		source: "pje",
		movements: [
			{ ...movementNumber(1), detail: "Intimado o CPF 123.456.789-09" },
		],
	});
	const tool = (name: string, input: unknown) =>
		bed.agentTools.find((item) => item.name === name)?.run(agent, input);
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
	expect(
		(await useCases.cases.getCase.execute(ctx, id)).opposingParty,
	).toContain("123.456.789-09");
});
