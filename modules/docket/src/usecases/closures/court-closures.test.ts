import { randomUUID } from "node:crypto";
import { testContext } from "@rito/module-kit/testing";
import { describe, expect, test } from "vitest";
import {
	api,
	calculation,
	closures,
	ctx,
	deadlines,
	PAGE,
	received,
	setupDeadlines,
} from "../../testing/deadlines.ts";

setupDeadlines();

describe("feriados do escritório", () => {
	const closure = {
		courtCode: "TJMG",
		locality: null,
		startsOn: "2027-03-10",
		endsOn: "2027-03-10",
		kind: "closed" as const,
		reason: "Luto oficial",
		source: null,
	};

	test("entra na conta com o nome, e só para este escritório", async () => {
		await closures.createCourtClosure.execute(ctx, closure);
		const result = await api.compute(ctx, calculation);
		// Sem o dia 10, falta um depois de 23/03. De 24 a 26 é Semana Santa: vai para segunda, 29.
		expect(result.dueOn).toBe("2027-03-29");
		expect(JSON.stringify(result.skipped)).toContain("Luto oficial");
		expect((await api.compute(testContext(), calculation)).dueOn).toBe(
			"2027-03-23",
		);
	});

	test("apagar avisa nos prazos que contavam com ele, sem mudar a data", async () => {
		const saved = await closures.createCourtClosure.execute(ctx, closure);
		const deadline = await deadlines.createDeadline.execute(ctx, {
			title: "Contestação",
			notes: null,
			caseId: null,
			calculation,
		});
		const { affectedDeadlineIds } = await closures.deleteCourtClosure.execute(
			ctx,
			saved.id,
		);
		expect(affectedDeadlineIds).toEqual([deadline.id]);
		const after = await deadlines.getDeadline.execute(ctx, deadline.id);
		expect(after.dueOn).toBe("2027-03-29");
		expect(after.warnings.join(" ")).toContain("vence em 23/03/2027");
	});

	test("apagar avisa também no item provisório e no prazo em horas", async () => {
		// Publicação em 09/03; o dia 10 estava fechado.
		const more = { availableOn: "2027-03-08", publishedOn: "2027-03-09" };
		const saved = await closures.createCourtClosure.execute(ctx, closure);
		for (const [text, before] of [
			["Vista às partes.", "2027-03-11"],
			["Cumpra-se em 24 horas.", "2027-03-11"],
		]) {
			const { first } = await received({ ...more, text });
			expect(first.dueOn).toBe(before);
		}
		const { affectedDeadlineIds } = await closures.deleteCourtClosure.execute(
			ctx,
			saved.id,
		);
		expect(affectedDeadlineIds).toHaveLength(2);
		for (const item of (await deadlines.listDeadlines.execute(ctx, {}, PAGE))
			.items) {
			expect(item.warnings.join(" ")).toContain("vence em 10/03/2027");
		}
	});

	test("prazo dispensado e reaberto depois de apagar o feriado também avisa", async () => {
		const saved = await closures.createCourtClosure.execute(ctx, closure);
		const { first } = await received();
		expect(first.dueOn).toBe("2027-03-29");
		const dismissed = await deadlines.dismissDeadline.execute(ctx, first.id, {
			version: first.version,
			reason: "É da outra parte",
		});
		expect(
			(await closures.deleteCourtClosure.execute(ctx, saved.id))
				.affectedDeadlineIds,
		).toEqual([]);
		const reopened = await deadlines.reopenDeadline.execute(ctx, first.id, {
			version: dismissed.version,
		});
		expect(reopened.dueOn).toBe("2027-03-29");
		expect(reopened.warnings.join(" ")).toContain("23/03/2027");
	});

	test("o contrato aceita cidade e recesso", async () => {
		await closures.createCourtClosure.execute(ctx, {
			...closure,
			locality: "Contagem",
		});
		const dueOn = async (extra: object) =>
			(await api.compute(ctx, { ...calculation, ...extra })).dueOn;
		expect(await dueOn({})).toBe("2027-03-23");
		expect(await dueOn({ locality: "contagem" })).toBe("2027-03-29");
		const december = { availableOn: "2026-12-16", days: 5 };
		// Publicação 17/12: conta 18, 21, 22, 23 e 24/12; ou 18/12 e de 21 a 26/01.
		expect(await dueOn({ ...december, recess: "suspends" })).toBe("2027-01-26");
		const running = await dueOn({ ...december, recess: "runs" });
		expect(running < "2027-01-01").toBe(true);
	});

	test("quem não é dono nem administrador não cadastra", async () => {
		const member = testContext({
			tenantId: ctx.tenantId,
			actor: { kind: "user", userId: randomUUID(), role: "member" },
		});
		await expect(
			closures.createCourtClosure.execute(member, closure),
		).rejects.toMatchObject({
			code: "forbidden",
		});
	});
});
