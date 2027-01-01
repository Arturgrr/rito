import { randomUUID } from "node:crypto";
import { asAgent, testContext } from "@rito/module-kit/testing";
import { describe, expect, test } from "vitest";
import {
	addCase,
	calculation,
	ctx,
	database,
	deadlines,
	deliver,
	eventNames,
	known,
	manual,
	noticePayload,
	ownEvents,
	PAGE,
	received,
	setupDeadlines,
	tasks,
} from "../../testing/deadlines.ts";

setupDeadlines();

describe("ciclo de vida", () => {
	test("propor, confirmar com outra data, cumprir e reabrir deixa rastro", async () => {
		const { first } = await received();
		expect(first).toMatchObject({
			status: "proposed",
			dueOn: "2027-03-23",
			computedDueOn: "2027-03-23",
			createdByKind: "system",
		});
		expect(first.excerpt).toContain("15 (quinze) dias úteis");

		const confirmed = await deadlines.confirmDeadline.execute(ctx, first.id, {
			version: first.version,
			dueOn: "2027-03-25",
		});
		expect(confirmed).toMatchObject({
			status: "open",
			dueOn: "2027-03-25",
			computedDueOn: "2027-03-23",
		});
		expect(confirmed.warnings[0]).toContain("DEPOIS do calculado");

		const done = await deadlines.completeDeadline.execute(ctx, first.id, {
			version: confirmed.version,
			note: "Protocolado",
		});
		expect(done).toMatchObject({ status: "done", closingNote: "Protocolado" });
		const reopened = await deadlines.reopenDeadline.execute(ctx, first.id, {
			version: done.version,
		});
		expect(reopened).toMatchObject({ status: "open", closedAt: null });

		const { history } = await deadlines.getDeadline.execute(ctx, first.id);
		expect(history.map((entry) => entry.action)).toEqual([
			"reopened",
			"completed",
			"confirmed",
			"proposed",
		]);
		const { actor } = ctx;
		expect(history[2]).toMatchObject({
			actorUserId: actor.kind === "user" ? actor.userId : null,
			changes: { dueOn: { from: "2027-03-23", to: "2027-03-25" } },
		});
		expect(await eventNames()).toEqual([
			"deadlines.deadline_proposed",
			"deadlines.deadline_confirmed",
			"deadlines.deadline_changed",
			"deadlines.deadline_completed",
			"deadlines.deadline_changed",
		]);
		// Confirmar com outra data conta a data antiga para quem guarda cópia, como a agenda.
		expect((await ownEvents())[2]?.payload).toMatchObject({
			dueOn: "2027-03-25",
			previousDueOn: "2027-03-23",
		});
	});

	test("recalcular na edição guarda a primeira data e troca os avisos da conta", async () => {
		const { first } = await received({ text: "Prazo de 15 dias." });
		expect(first.alternative).toMatchObject({
			dueOn: "2027-03-17",
			counting: "calendar_days",
		});
		expect(first.warnings.join(" ")).toContain("vence em 17/03/2027");
		const edited = await deadlines.updateDeadline.execute(ctx, first.id, {
			version: first.version,
			calculation: { ...calculation, days: 5 },
			countingConfirmed: true,
			reason: "O prazo é de cinco dias",
		});
		// 3, 4, 5, 8 e 9 de março
		expect(edited).toMatchObject({
			status: "proposed",
			dueOn: "2027-03-09",
			computedDueOn: "2027-03-23",
			// Os avisos e a outra data são da conta nova, não da antiga.
			alternative: null,
		});
		expect(edited.warnings.join(" ")).not.toContain("17/03/2027");
		const { history } = await deadlines.getDeadline.execute(ctx, first.id);
		expect(history[0]).toMatchObject({
			action: "edited",
			reason: "O prazo é de cinco dias",
			changes: { dueOn: { from: "2027-03-23", to: "2027-03-09" } },
		});
	});

	test("proposta dispensada e reaberta volta a esperar confirmação", async () => {
		const { first } = await received();
		const dismissed = await deadlines.dismissDeadline.execute(ctx, first.id, {
			version: first.version,
			reason: "É da outra parte",
		});
		expect(dismissed.status).toBe("dismissed");
		const reopened = await deadlines.reopenDeadline.execute(ctx, first.id, {
			version: dismissed.version,
		});
		expect(reopened.status).toBe("proposed");
	});

	test("não cumpre o que ninguém confirmou nem edita o que já foi cumprido", async () => {
		const { first } = await received();
		await expect(
			deadlines.completeDeadline.execute(ctx, first.id, {
				version: first.version,
			}),
		).rejects.toMatchObject({ code: "conflict" });
		const created = await deadlines.createDeadline.execute(ctx, manual);
		const done = await deadlines.completeDeadline.execute(ctx, created.id, {
			version: created.version,
		});
		await expect(
			deadlines.updateDeadline.execute(ctx, created.id, {
				version: done.version,
				dueOn: "2030-06-01",
			}),
		).rejects.toMatchObject({ code: "conflict" });
	});

	test("caso que não existe é recusado", async () => {
		await expect(
			deadlines.createDeadline.execute(ctx, {
				...manual,
				caseId: randomUUID(),
			}),
		).rejects.toMatchObject({ code: "not_found" });
	});
});

describe("duas pessoas ao mesmo tempo", () => {
	test.each(["confirm", "complete"] as const)(
		"%s: só uma vence e o histórico tem uma linha",
		async (action) => {
			const target =
				action === "confirm"
					? (await received()).first
					: await deadlines.createDeadline.execute(ctx, manual);
			const act = (dueOn: string) =>
				action === "confirm"
					? deadlines.confirmDeadline.execute(ctx, target.id, {
							version: target.version,
							dueOn,
						})
					: deadlines.completeDeadline.execute(ctx, target.id, {
							version: target.version,
						});
			const results = await Promise.allSettled([
				act("2027-03-22"),
				act("2027-03-23"),
				act("2027-03-24"),
			]);
			expect(
				results.filter((item) => item.status === "fulfilled"),
			).toHaveLength(1);
			for (const result of results) {
				if (result.status === "rejected") {
					expect(result.reason).toMatchObject({ code: "conflict" });
				}
			}
			const { history } = await deadlines.getDeadline.execute(ctx, target.id);
			expect(history).toHaveLength(2);
		},
	);
});

test("a trilha diz qual prazo e qual tarefa, sem CPF e sem o texto da publicação", async () => {
	const cpf = "000.000.001-91";
	const { first } = await received({
		text: "Contestação em 15 dias úteis. Trecho reservado do despacho.",
		cnjNumber: "00000030420278130024",
	});
	await deadlines.confirmDeadline.execute(ctx, first.id, first);
	const task = await tasks.createTask.execute(ctx, {
		title: "Ligar para o cliente",
		notes: null,
		dueOn: null,
		caseId: null,
		deadlineId: null,
	});
	await tasks.completeTask.execute(ctx, task.id, task.version);
	const long = await tasks.createTask.execute(ctx, {
		title: `${cpf} ${"x".repeat(280)}`,
		notes: null,
		dueOn: null,
		caseId: null,
		deadlineId: null,
	});
	await tasks.deleteTask.execute(ctx, long.id);
	const summaries = (await database.pendingEvents("docket"))
		.filter((event) => event.tenantId === ctx.tenantId)
		.flatMap(({ payload }) =>
			typeof payload === "object" && payload && "summary" in payload
				? [String(payload.summary)]
				: [],
		);
	const name =
		'"Contestação: 15 dias úteis" (processo 0000003-04.2027.8.13.0024)';
	expect(summaries.slice(0, 4)).toEqual([
		`Prazo proposto a partir de uma publicação: ${name}.`,
		`Prazo confirmado para 23/03/2027: ${name}.`,
		'Tarefa criada: "Ligar para o cliente".',
		'Tarefa concluída: "Ligar para o cliente".',
	]);
	expect(summaries.at(-1)).toMatch(/^Tarefa apagada: "\[CPF/);
	expect(summaries.join()).not.toContain(cpf);
	expect(summaries.join()).not.toContain("reservado");
});

test("número do processo e tribunal separam prazos parecidos", async () => {
	const cnjNumber = "00000020320278130024";
	const { first } = await received({
		text: "Prazo fatal: 05/03/2027.",
		cnjNumber,
	});
	expect(first).toMatchObject({ cnjNumber, courtCode: "TJMG" });
	expect(await deadlines.getDeadline.execute(ctx, first.id)).toMatchObject({
		cnjNumber,
	});

	// Criado à mão: só quando o caso não deixa dúvida de qual é o processo.
	const caseId = addCase({ cnjNumber });
	const byHand = await deadlines.createDeadline.execute(ctx, {
		...manual,
		caseId,
	});
	expect(byHand).toMatchObject({ cnjNumber, courtCode: "TJMG" });
	const [entry] = known.get(caseId)?.proceedings ?? [];
	if (entry) {
		known.get(caseId)?.proceedings.push({ ...entry, id: randomUUID() });
	}
	expect(
		(await deadlines.getDeadline.execute(ctx, byHand.id)).cnjNumber,
	).toBeNull();
	expect(
		(await deadlines.createDeadline.execute(ctx, manual)).courtCode,
	).toBeNull();

	// Publicação sem caso: o agente não vê de qual processo é.
	expect(
		(await deadlines.listDeadlines.execute(asAgent(ctx), {}, PAGE)).items.find(
			(item) => item.id === first.id,
		),
	).toMatchObject({ cnjNumber: null, courtCode: null });
});

test("prazo criado por uma pessoa a partir da publicação", async () => {
	const caseId = addCase();
	const payload = noticePayload({ caseId });
	const mine = await deadlines.createDeadline.execute(ctx, {
		...manual,
		noticeId: payload.noticeId,
	});
	// O prazo da pessoa não impede o Rito de propor os que achar no texto.
	await deliver("propose-deadlines", payload);
	await deadlines.createDeadline.execute(ctx, manual);
	const { items } = await deadlines.listDeadlines.execute(
		ctx,
		{ noticeId: payload.noticeId },
		PAGE,
	);
	expect(items.map((item) => [item.status, item.dueOn])).toEqual([
		["proposed", "2027-03-23"],
		["open", "2030-05-10"],
	]);
	expect(
		(await deadlines.getDeadline.execute(ctx, mine.id)).related,
	).toMatchObject([{ relation: "same_notice", dueOn: "2027-03-23" }]);
	const later = await deadlines.createDeadline.execute(ctx, {
		...manual,
		noticeId: payload.noticeId,
	});
	expect(later.caseId).toBe(caseId);
});

test("alterar, dispensar e reabrir avisam os outros módulos", async () => {
	const created = await deadlines.createDeadline.execute(ctx, manual);
	const noted = await deadlines.updateDeadline.execute(ctx, created.id, {
		version: created.version,
		notes: "Só uma anotação",
	});
	const moved = await deadlines.updateDeadline.execute(ctx, created.id, {
		version: noted.version,
		dueOn: "2030-05-08",
	});
	const dismissed = await deadlines.dismissDeadline.execute(ctx, created.id, {
		version: moved.version,
		reason: "Acordo homologado",
	});
	await deadlines.reopenDeadline.execute(ctx, created.id, {
		version: dismissed.version,
	});
	const events = await ownEvents();
	expect(events[0]?.name).toBe("deadlines.deadline_confirmed");
	// A anotação não gera evento.
	expect(events.slice(1)).toMatchObject([
		{ payload: { status: "open", previousDueOn: "2030-05-10" } },
		{ payload: { status: "dismissed", dueOn: "2030-05-08" } },
		{ payload: { status: "open", previousDueOn: "2030-05-08" } },
	]);
	for (const event of events.slice(1)) {
		expect(event.name).toBe("deadlines.deadline_changed");
	}
});

test("um escritório não vê nem altera o prazo do outro", async () => {
	const created = await deadlines.createDeadline.execute(ctx, manual);
	const other = testContext();
	expect((await deadlines.listDeadlines.execute(other, {}, PAGE)).total).toBe(
		0,
	);
	for (const attempt of [
		() => deadlines.getDeadline.execute(other, created.id),
		() => deadlines.completeDeadline.execute(other, created.id, { version: 1 }),
		() =>
			deadlines.dismissDeadline.execute(other, created.id, {
				version: 1,
				reason: "invasão",
			}),
	]) {
		await expect(attempt()).rejects.toMatchObject({ code: "not_found" });
	}
	await expect(
		tasks.createTask.execute(other, {
			title: "Tarefa invasora",
			notes: null,
			dueOn: null,
			caseId: null,
			deadlineId: created.id,
		}),
	).rejects.toMatchObject({ code: "not_found" });
	expect((await deadlines.getDeadline.execute(ctx, created.id)).status).toBe(
		"open",
	);
});
