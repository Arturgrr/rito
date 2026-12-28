import { type Movement, movementsAdded } from "@rito/contracts";
import { systemContext } from "@rito/module-kit";
import { testContext } from "@rito/module-kit/testing";
import { afterAll, beforeAll, expect, test } from "vitest";
import {
	type CasesTestBed,
	createCasesTestBed,
	movementNumber,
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

test("andamentos: gravação simultânea e repetida não duplica e avisa uma vez por novidade", async () => {
	const ctx = testContext();
	const { proceedingId, caseId } = await bed.caseWithProceeding(ctx);
	const system = systemContext(ctx.tenantId, "datajud-sync");
	const batch = Array.from({ length: 30 }, (_, n) => movementNumber(n));
	const append = (
		movements: Movement[],
		source: "datajud" | "pje" = "datajud",
	) => api.appendMovements(system, { proceedingId, source, movements });

	const results = await Promise.all([
		append(batch),
		append([...batch].reverse()),
		append([...batch, ...batch]),
		append(batch.slice(10)),
	]);
	expect(results.reduce((sum, { added }) => sum + added, 0)).toBe(30);
	const page = await useCases.movements.listProceedingMovements.execute(
		ctx,
		proceedingId,
		{
			page: 1,
			pageSize: 5,
		},
	);
	expect(page.total).toBe(30);
	expect(page.items[0]?.title).toBe("Andamento 29");

	const events = await bed.eventsOf(ctx, movementsAdded.name);
	expect(events).toHaveLength(1);
	expect(events[0]?.payload).toMatchObject({
		caseId,
		count: 30,
		latestTitle: "Andamento 29",
		latestOn: "2026-01-30",
	});
	expect(await append(batch)).toEqual({ added: 0 });
	expect(await append([])).toEqual({ added: 0 });
	expect(await bed.eventsOf(ctx, movementsAdded.name)).toHaveLength(1);
	// O mesmo código vindo de outra origem é outro registro.
	expect(await append([movementNumber(1)], "pje")).toEqual({ added: 1 });
});

test("andamento: lote grande, caractere nulo e dia do último pelo fuso de São Paulo", async () => {
	const ctx = testContext();
	const { proceedingId } = await bed.caseWithProceeding(ctx);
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
		await api.appendMovements(ctx, {
			proceedingId,
			source: "eproc",
			movements: many,
		}),
	).toEqual({ added: 2501 });
	expect(
		(await bed.eventsOf(ctx, movementsAdded.name))[0]?.payload,
	).toMatchObject({
		latestTitle: "Texto do PDF",
		latestOn: "2026-06-01",
	});
});
