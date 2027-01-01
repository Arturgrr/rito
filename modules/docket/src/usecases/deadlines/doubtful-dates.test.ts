import { addDays, today } from "@rito/module-kit";
import { asAgent } from "@rito/module-kit/testing";
import { afterEach, describe, expect, test, vi } from "vitest";
import {
	api,
	calculation,
	closures,
	ctx,
	deadlines,
	manual,
	ownEvents,
	PAGE,
	received,
	setupDeadlines,
	tool,
} from "../../testing/deadlines.ts";

setupDeadlines();
afterEach(() => {
	vi.useRealTimers();
});

describe("a data mais cedo enquanto há dúvida", () => {
	/** Publicação de `days` dias atrás, para o painel, que usa a data de hoje. */
	const recent = (text: string, days = 0) => {
		const availableOn = addDays(today(), -days);
		return received({ text, availableOn, publishedOn: availableOn });
	};
	const board = () => deadlines.getDeadlineBoard.execute(ctx);
	const ids = (part: { items: { id: string }[] }) =>
		part.items.map((item) => item.id);

	test("vale na lista, nos filtros, no contrato, no agente e nos eventos, até alguém confirmar", async () => {
		const { first, payload } = await received({
			text: "Prazo de 15 dias.",
			cnjNumber: "00000010220278130024",
		});
		const doubt = { dueOn: "2027-03-23", earliestOn: "2027-03-17" };
		expect(first).toMatchObject({ ...doubt, needsReading: false });
		const sooner = await deadlines.createDeadline.execute(ctx, {
			...manual,
			dueOn: "2027-03-20",
		});
		const listed = async (
			filter: Parameters<typeof deadlines.listDeadlines.execute>[1],
		) => ids(await deadlines.listDeadlines.execute(ctx, filter, PAGE));
		expect(await listed({})).toEqual([first.id, sooner.id]);
		expect(await listed({ to: "2027-03-17" })).toEqual([first.id]);
		expect(await listed({ from: "2027-03-18" })).toEqual([sooner.id]);
		expect(await api.listPending(ctx, { until: "2027-03-17" })).toMatchObject([
			{ id: first.id, ...doubt, needsReading: false },
		]);
		expect(
			await tool("list_deadlines").run(asAgent(ctx), { to: "2027-03-17" }),
		).toMatchObject({ items: [doubt] });
		expect((await ownEvents())[0]?.payload).toMatchObject({
			...doubt,
			needsReading: false,
			noticeAvailableOn: payload.availableOn,
		});

		const confirmed = await deadlines.confirmDeadline.execute(ctx, first.id, {
			version: first.version,
			dueOn: first.dueOn,
		});
		expect(confirmed.earliestOn).toBe("2027-03-23");
		expect((await ownEvents()).at(-1)).toMatchObject({
			name: "deadlines.deadline_confirmed",
			payload: { earliestOn: "2027-03-23" },
		});
		expect(await listed({ to: "2027-03-17" })).toEqual([]);
	});

	test("prazo que passa pelo recesso já pode vencer antes", async () => {
		const { first } = await received({
			text: "Contestação no prazo de 15 dias úteis.",
			availableOn: "2027-12-03",
			publishedOn: "2027-12-06",
		});
		expect(first.alternative?.dueOn).toBe(first.earliestOn);
		expect(first.earliestOn < "2028-01-01").toBe(true);
		expect(first.dueOn > "2028-01-20").toBe(true);
	});

	test("escolher outra data acaba com a dúvida; devolver a mesma data não", async () => {
		const { first } = await received({ text: "Prazo de 15 dias." });
		const same = await deadlines.updateDeadline.execute(ctx, first.id, {
			version: first.version,
			dueOn: first.dueOn,
			notes: "Só uma anotação",
		});
		expect(same.earliestOn).toBe("2027-03-17");
		expect(same.alternative).not.toBeNull();
		const chosen = await deadlines.updateDeadline.execute(ctx, first.id, {
			version: same.version,
			dueOn: "2027-03-22",
		});
		expect(chosen).toMatchObject({
			status: "proposed",
			earliestOn: "2027-03-22",
			alternative: null,
		});
		// Só a dúvida pode mudar, e quem guarda cópia precisa saber.
		expect((await ownEvents()).at(-1)?.payload).toMatchObject({
			dueOn: "2027-03-22",
			earliestOn: "2027-03-22",
		});
	});

	test("feriado apagado adianta também a outra data possível", async () => {
		const closure = await closures.createCourtClosure.execute(ctx, {
			courtCode: "TJMG",
			locality: null,
			startsOn: "2027-03-17",
			endsOn: "2027-03-17",
			kind: "closed",
			reason: "Feriado de teste",
			source: null,
		});
		const { first } = await received({ text: "Prazo de 15 dias." });
		expect(first).toMatchObject({
			dueOn: "2027-03-29",
			earliestOn: "2027-03-18",
		});
		const { affectedDeadlineIds } = await closures.deleteCourtClosure.execute(
			ctx,
			closure.id,
		);
		expect(affectedDeadlineIds).toEqual([first.id]);
		expect(await deadlines.getDeadline.execute(ctx, first.id)).toMatchObject({
			earliestOn: "2027-03-17",
		});
		expect((await ownEvents()).at(-1)).toMatchObject({
			name: "deadlines.deadline_changed",
			payload: { earliestOn: "2027-03-17" },
		});
	});

	test("painel: a proposta aparece pela data mais cedo e a publicação para ler fica à parte", async () => {
		// Uma quarta-feira longe de feriado e recesso: fim de semana e dia fechado mudam o que já venceu.
		vi.useFakeTimers({ toFake: ["Date"], now: new Date("2027-08-18T15:00Z") });
		const old = (await recent("Vista às partes.", 40)).first;
		const fresh = (await recent("Vista às partes.", 20)).first;
		expect(old).toMatchObject({ basis: "provisional", needsReading: true });
		const lateOld = (await recent("Prazo de 5 dias úteis.", 60)).first;
		const lateNew = (await recent("Prazo de 5 dias úteis.", 30)).first;
		const confirmed = await deadlines.createDeadline.execute(ctx, {
			...manual,
			dueOn: addDays(today(), -3),
		});
		// Vence daqui a dias em dias úteis, mas pode vencer já em dias corridos.
		const doubtful = (await recent("Prazo de 15 dias.", 12)).first;
		expect(doubtful.earliestOn < doubtful.dueOn).toBe(true);

		const seen = await board();
		expect(seen.readings).toMatchObject({ total: 2 });
		expect(ids(seen.readings)).toEqual([fresh.id, old.id]);
		expect(ids(seen.overdue)).toEqual([confirmed.id, lateNew.id, lateOld.id]);
		const soon = [...ids(seen.dueToday), ...ids(seen.nextSevenDays)];
		expect(soon).toEqual([doubtful.id]);
		expect(ids(seen.toConfirm)).toEqual([lateOld.id, lateNew.id, doubtful.id]);
		expect(
			ids(
				await deadlines.listDeadlines.execute(
					ctx,
					{ needsReading: true },
					PAGE,
				),
			),
		).toEqual([old.id, fresh.id]);
		// Fora do painel, a lista comum continua trazendo tudo.
		expect((await deadlines.listDeadlines.execute(ctx, {}, PAGE)).total).toBe(
			6,
		);

		await deadlines.updateDeadline.execute(ctx, fresh.id, {
			version: fresh.version,
			dueOn: addDays(today(), 3),
		});
		const after = await board();
		expect(ids(after.readings)).toEqual([old.id]);
		expect(ids(after.nextSevenDays)).toContain(fresh.id);
	});
});

describe("refazer a conta", () => {
	test("sem confirmar a contagem, a data mais cedo e o aviso continuam", async () => {
		const { first } = await received({ text: "Prazo de 15 dias." });
		const edit = (
			version: number,
			data: Partial<Parameters<typeof deadlines.updateDeadline.execute>[2]>,
		) => deadlines.updateDeadline.execute(ctx, first.id, { version, ...data });
		const prefilled = await edit(first.version, { calculation });
		expect(prefilled).toMatchObject({
			dueOn: "2027-03-23",
			earliestOn: "2027-03-17",
			alternative: { dueOn: "2027-03-17", counting: "calendar_days" },
		});
		expect(prefilled.warnings.join(" ")).toContain(
			"Ninguém confirmou se os dias são úteis ou corridos",
		);
		// A dúvida sobrevive a outra edição sem confirmação, mesmo quando as duas contas dão a mesma data.
		const single = await edit(prefilled.version, {
			calculation: { ...calculation, days: 1 },
			countingConfirmed: false,
		});
		expect(single.earliestOn).toBe(single.dueOn);
		const again = await edit(single.version, {
			calculation: { ...calculation, days: 5 },
		});
		expect(again).toMatchObject({
			dueOn: "2027-03-09",
			earliestOn: "2027-03-08",
		});
		const confirmed = await edit(again.version, {
			calculation,
			countingConfirmed: true,
		});
		expect(confirmed).toMatchObject({
			dueOn: "2027-03-23",
			earliestOn: "2027-03-23",
			alternative: null,
		});
		expect(confirmed.warnings.join(" ")).not.toContain("Ninguém confirmou");
	});

	test("confirmar os dias não responde a dúvida do recesso, a não ser que a pessoa diga", async () => {
		const { first } = await received({
			text: "Prazo de 15 dias.",
			availableOn: "2027-12-03",
			publishedOn: "2027-12-06",
		});
		const december = { ...calculation, availableOn: "2027-12-03" };
		const counted = await deadlines.updateDeadline.execute(ctx, first.id, {
			version: first.version,
			calculation: december,
			countingConfirmed: true,
		});
		expect(counted.earliestOn < counted.dueOn).toBe(true);
		const settled = await deadlines.updateDeadline.execute(ctx, first.id, {
			version: counted.version,
			calculation: { ...december, recess: "suspends" },
			countingConfirmed: true,
		});
		expect(settled.earliestOn).toBe(settled.dueOn);
	});

	test("o título automático segue a conta; o que a pessoa escreveu fica", async () => {
		const recount = async (
			text: string,
			data: Partial<Parameters<typeof deadlines.updateDeadline.execute>[2]>,
		) => {
			const { first } = await received({ text });
			const edited = await deadlines.updateDeadline.execute(ctx, first.id, {
				version: first.version,
				// O formulário devolve o título que recebeu.
				title: first.title,
				...data,
			});
			return [first.title, edited.title];
		};
		const calendar = { ...calculation, counting: "calendar_days" as const };
		expect(
			await recount("Pagamento em 15 dias.", {
				calculation: calendar,
				countingConfirmed: true,
			}),
		).toEqual(["Pagamento: 15 dias úteis", "Pagamento: 15 dias corridos"]);
		expect(
			await recount("Contestação até 05/03/2027.", { calculation }),
		).toEqual(["Contestação: até 05/03/2027", "Contestação: 15 dias úteis"]);
		expect(
			await recount("Contestação até 05/03/2027.", { dueOn: "2027-03-04" }),
		).toEqual(["Contestação: até 05/03/2027", "Contestação: até 04/03/2027"]);
		expect(await recount("Vista às partes.", { calculation })).toEqual([
			"Analisar publicação (Intimação)",
			"Prazo: 15 dias úteis",
		]);

		const { first } = await received({ text: "Pagamento em 15 dias." });
		const named = await deadlines.updateDeadline.execute(ctx, first.id, {
			version: first.version,
			title: "Acordo: 15 dias úteis",
		});
		const kept = await deadlines.updateDeadline.execute(ctx, first.id, {
			version: named.version,
			title: named.title,
			calculation: calendar,
		});
		expect(kept.title).toBe("Acordo: 15 dias úteis");
	});
});
