import { randomUUID } from "node:crypto";
import { proceedingRegistered } from "@rito/contracts";
import { testContext } from "@rito/module-kit/testing";
import { afterAll, beforeAll, expect, test } from "vitest";
import {
	type CasesTestBed,
	CNJ,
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

test("o mesmo processo não entra duas vezes e número errado é recusado", async () => {
	const ctx = testContext();
	const { caseId } = await bed.caseWithProceeding(ctx);
	const other = await bed.openCase(ctx, "Outro caso");
	await expect(
		useCases.proceedings.registerProceeding.execute(ctx, other.id, {
			cnjNumber: CNJ,
		}),
	).rejects.toMatchObject({ code: "conflict", details: { caseId } });
	await expect(
		useCases.proceedings.registerProceeding.execute(ctx, other.id, {
			cnjNumber: "0000832-36.2018.4.01.3202",
		}),
	).rejects.toMatchObject({ code: "invalid_input" });
});

test("mover o processo leva os andamentos e avisa os outros módulos", async () => {
	const ctx = testContext();
	const { caseId, proceedingId } = await bed.caseWithProceeding(ctx);
	await api.appendMovements(ctx, {
		proceedingId,
		source: "datajud",
		movements: [movementNumber(1)],
	});
	const right = await bed.openCase(ctx, "Caso certo");
	await useCases.proceedings.moveProceeding.execute(
		ctx,
		proceedingId,
		right.id,
	);

	expect(await useCases.cases.getCase.execute(ctx, right.id)).toMatchObject({
		status: "active",
		proceedings: [{ id: proceedingId, caseId: right.id }],
	});
	expect(
		(await useCases.cases.getCase.execute(ctx, caseId)).proceedings,
	).toEqual([]);
	expect(
		(
			await useCases.cases.getCaseTimeline.execute(ctx, right.id, {
				page: 1,
				pageSize: 5,
			})
		).total,
	).toBe(1);
	expect(
		(await bed.eventsOf(ctx, proceedingRegistered.name)).map((e) => e.payload),
	).toMatchObject([{ caseId }, { proceedingId, caseId: right.id }]);

	await expect(
		useCases.proceedings.moveProceeding.execute(ctx, proceedingId, right.id),
	).rejects.toMatchObject({ code: "conflict" });
	await expect(
		useCases.proceedings.moveProceeding.execute(
			ctx,
			proceedingId,
			randomUUID(),
		),
	).rejects.toEqual(notFoundError);
	await useCases.cases.closeCase.execute(ctx, caseId);
	await expect(
		useCases.proceedings.moveProceeding.execute(ctx, proceedingId, caseId),
	).rejects.toMatchObject({ code: "conflict" });
});

test("mudanças cruzadas ao mesmo tempo não travam uma à outra", async () => {
	const ctx = testContext();
	const a = await bed.caseWithProceeding(ctx);
	const b = await bed.openCase(ctx, "Outro");
	const second = await useCases.proceedings.registerProceeding.execute(
		ctx,
		b.id,
		{
			cnjNumber: OTHER_CNJ,
		},
	);
	await Promise.all([
		useCases.proceedings.moveProceeding.execute(ctx, a.proceedingId, b.id),
		useCases.proceedings.moveProceeding.execute(ctx, second.id, a.caseId),
		useCases.proceedings.updateProceeding.execute(ctx, second.id, {
			sealed: true,
		}),
		useCases.cases.setCaseAgentAccess.execute(ctx, a.caseId, true),
	]);
	expect(
		(await useCases.cases.getCase.execute(ctx, a.caseId)).proceedings,
	).toMatchObject([{ id: second.id, sealed: true }]);
	expect(
		(await useCases.cases.getCase.execute(ctx, b.id)).proceedings,
	).toMatchObject([{ id: a.proceedingId }]);
});

test("remove cadastro errado só sem andamentos, e o número fica livre", async () => {
	const ctx = testContext();
	const { caseId, proceedingId } = await bed.caseWithProceeding(ctx);
	await useCases.proceedings.removeProceeding.execute(ctx, proceedingId);
	expect(await api.findProceedingByCnj(ctx, CNJ)).toBeNull();
	const again = await useCases.proceedings.registerProceeding.execute(
		ctx,
		caseId,
		{
			cnjNumber: CNJ,
		},
	);

	// Andamento chegando na mesma hora: ou ele é gravado, ou o processo sai; nunca os dois.
	const [removed, appended] = await Promise.allSettled([
		useCases.proceedings.removeProceeding.execute(ctx, again.id),
		api.appendMovements(ctx, {
			proceedingId: again.id,
			source: "datajud",
			movements: [movementNumber(1)],
		}),
	]);
	expect([removed.status, appended.status].sort()).toEqual([
		"fulfilled",
		"rejected",
	]);

	const kept = await useCases.proceedings.registerProceeding.execute(
		ctx,
		caseId,
		{
			cnjNumber: OTHER_CNJ,
		},
	);
	await api.appendMovements(ctx, {
		proceedingId: kept.id,
		source: "datajud",
		movements: [movementNumber(1)],
	});
	await expect(
		useCases.proceedings.removeProceeding.execute(ctx, kept.id),
	).rejects.toMatchObject({
		code: "conflict",
	});
	expect(
		await useCases.proceedings.updateProceeding.execute(ctx, kept.id, {
			monitored: false,
		}),
	).toMatchObject({ monitored: false });
});
