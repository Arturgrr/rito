import { randomUUID } from "node:crypto";
import { asAgent } from "@rito/module-kit/testing";
import { describe, expect, test } from "vitest";
import {
	addCase,
	ctx,
	deadlines,
	deliver,
	known,
	noticePayload,
	ownEvents,
	PAGE,
	received,
	recheckCases,
	setupDeadlines,
	tasks,
} from "../../testing/deadlines.ts";

setupDeadlines();

describe("processo que muda de caso", () => {
	const linkNotice = (
		noticeId: string,
		caseId: string | null,
		occurredAt?: string,
		more: { chosenByPerson?: boolean; secret?: boolean } = {},
	) =>
		deliver(
			"follow-notice-link",
			{
				noticeId,
				caseId,
				proceedingId: null,
				chosenByPerson: true,
				secret: false,
				...more,
			},
			randomUUID(),
			occurredAt,
		);
	const register = (cnjNumber: string, caseId: string) =>
		deliver("link-proceeding", {
			proceedingId: randomUUID(),
			caseId,
			cnjNumber,
			courtCode: "TJMG",
		});

	test("os prazos e as tarefas deles acompanham", async () => {
		const cnjNumber = "50000000520278130024";
		const oldCase = addCase({ cnjNumber });
		const { first } = await received({ cnjNumber });
		const task = await tasks.createTask.execute(ctx, {
			title: "Separar provas",
			notes: null,
			dueOn: null,
			caseId: null,
			deadlineId: first.id,
		});
		expect(task.caseId).toBe(oldCase);
		known.delete(oldCase);
		const newCase = addCase({ cnjNumber, sealed: true });
		await register(cnjNumber, newCase);

		expect(await deadlines.getDeadline.execute(ctx, first.id)).toMatchObject({
			caseId: newCase,
			dueOn: first.dueOn,
		});
		expect(
			(await tasks.listTasks.execute(ctx, {}, PAGE)).items[0]?.caseId,
		).toBe(newCase);
		expect(
			(await deadlines.listDeadlines.execute(asAgent(ctx), {}, PAGE)).total,
		).toBe(0);
		expect((await ownEvents()).at(-1)).toMatchObject({
			name: "deadlines.deadline_changed",
			payload: { caseId: newCase, previousDueOn: first.dueOn },
		});

		// Evento antigo entregue de novo: vale o caso de agora.
		await register(cnjNumber, oldCase);
		expect((await deadlines.getDeadline.execute(ctx, first.id)).caseId).toBe(
			newCase,
		);
	});

	test("o prazo que uma pessoa ligou a outro caso fica onde está", async () => {
		const cnjNumber = "50000000620278130024";
		const { first } = await received({ cnjNumber });
		const chosen = addCase();
		await deadlines.updateDeadline.execute(ctx, first.id, {
			version: first.version,
			caseId: chosen,
		});
		await register(cnjNumber, addCase({ cnjNumber }));
		expect((await deadlines.getDeadline.execute(ctx, first.id)).caseId).toBe(
			chosen,
		);
	});

	test("caso cadastrado depois como penal: refaz a proposta intocada e só avisa nas outras", async () => {
		const cnjNumber = "50000000720278130024";
		const text = "Prazo de 15 dias úteis.";
		const untouched = (await received({ cnjNumber, text })).first;
		const confirmed = (await received({ cnjNumber, text })).first;
		await deadlines.confirmDeadline.execute(ctx, confirmed.id, {
			version: confirmed.version,
			dueOn: confirmed.dueOn,
		});
		const edited = (await received({ cnjNumber, text })).first;
		await deadlines.updateDeadline.execute(ctx, edited.id, {
			version: edited.version,
			dueOn: "2027-03-22",
		});
		const caseId = addCase({ cnjNumber, area: "criminal" });
		await register(cnjNumber, caseId);

		const moved = await deadlines.getDeadline.execute(ctx, untouched.id);
		expect(moved).toMatchObject({
			caseId,
			dueOn: "2027-03-17",
			title: "Prazo: 15 dias corridos",
			alternative: { dueOn: "2027-03-23" },
		});
		expect(moved.warnings.join(" ")).toContain("de 23/03/2027 para 17/03/2027");
		for (const [id, dueOn, status] of [
			[confirmed.id, "2027-03-23", "open"],
			[edited.id, "2027-03-22", "proposed"],
		] as const) {
			const kept = await deadlines.getDeadline.execute(ctx, id);
			expect(kept).toMatchObject({ caseId, dueOn, status });
			expect(kept.warnings.join(" ")).toContain("vence em 17/03/2027, antes");
		}
	});

	test("caso que muda de área: a tarefa periódica refaz a conta", async () => {
		const cnjNumber = "50000000820278130024";
		const caseId = addCase({ cnjNumber });
		const { first } = await received({ cnjNumber });
		const item = known.get(caseId);
		if (!item) throw new Error("caso sumiu");
		known.set(caseId, { ...item, area: "criminal" });
		await recheckCases();
		expect((await deadlines.getDeadline.execute(ctx, first.id)).dueOn).toBe(
			"2027-03-17",
		);
	});

	test("pessoa escolhe um caso penal: a proposta é refeita na hora", async () => {
		const { first } = await received();
		await deadlines.updateDeadline.execute(ctx, first.id, {
			version: first.version,
			caseId: addCase({ area: "criminal" }),
		});
		expect((await deadlines.getDeadline.execute(ctx, first.id)).dueOn).toBe(
			"2027-03-17",
		);
	});

	test("pessoa liga ou desliga a publicação: prazos e tarefas acompanham", async () => {
		const cnjNumber = "50000000920278130024";
		addCase({ cnjNumber });
		const { payload, first } = await received({ cnjNumber });
		await tasks.createTask.execute(ctx, {
			title: "Separar provas",
			notes: null,
			dueOn: null,
			caseId: null,
			deadlineId: first.id,
		});
		for (const [caseId, occurredAt] of [
			[addCase(), "2027-03-05T12:00:00.000Z"],
			[null, "2027-03-05T13:00:00.000Z"],
		] as const) {
			await linkNotice(payload.noticeId, caseId, occurredAt);
			// Nem o processo nem a tarefa periódica desfazem a escolha da pessoa.
			await register(cnjNumber, randomUUID());
			await recheckCases();
			expect((await deadlines.getDeadline.execute(ctx, first.id)).caseId).toBe(
				caseId,
			);
			expect(
				(await tasks.listTasks.execute(ctx, {}, PAGE)).items[0]?.caseId,
			).toBe(caseId);
		}
		// Evento antigo que chega atrasado
		await linkNotice(payload.noticeId, addCase(), "2027-03-05T12:30:00.000Z");
		expect(
			(await deadlines.getDeadline.execute(ctx, first.id)).caseId,
		).toBeNull();
	});

	test("ligação da publicação não muda o prazo que uma pessoa pôs em outro caso", async () => {
		const { payload, first } = await received();
		const chosen = addCase();
		await deadlines.updateDeadline.execute(ctx, first.id, {
			version: first.version,
			caseId: chosen,
		});
		await linkNotice(payload.noticeId, addCase());
		expect((await deadlines.getDeadline.execute(ctx, first.id)).caseId).toBe(
			chosen,
		);
	});

	test("ligação automática desfaz a escolha da pessoa e segue o caso novo, ou nenhum", async () => {
		const { payload, first } = await received();
		const caseOf = async () =>
			(await deadlines.getDeadline.execute(ctx, first.id)).caseId;
		const chosen = addCase();
		await linkNotice(payload.noticeId, chosen, "2027-03-05T12:00:00.000Z");
		expect(await caseOf()).toBe(chosen);
		const automatic = addCase();
		for (const [caseId, occurredAt] of [
			[automatic, "2027-03-05T13:00:00.000Z"],
			[null, "2027-03-05T14:00:00.000Z"],
		] as const) {
			await linkNotice(payload.noticeId, caseId, occurredAt, {
				chosenByPerson: false,
			});
			expect(await caseOf()).toBe(caseId);
			await recheckCases();
			expect(await caseOf()).toBe(caseId);
		}
		// A escolha antiga entregue de novo não volta.
		await linkNotice(payload.noticeId, chosen, "2027-03-05T12:00:00.000Z");
		expect(await caseOf()).toBeNull();
	});

	test("ligação que chega antes da publicação vale para os prazos dela", async () => {
		const payload = noticePayload();
		const caseId = addCase();
		await linkNotice(payload.noticeId, caseId);
		await deliver("propose-deadlines", payload);
		const { items } = await deadlines.listDeadlines.execute(
			ctx,
			{ noticeId: payload.noticeId },
			PAGE,
		);
		expect(items).toMatchObject([{ caseId }]);
	});
});
