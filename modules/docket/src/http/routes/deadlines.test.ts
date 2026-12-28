import { randomUUID } from "node:crypto";
import { addDays, today } from "@rito/module-kit";
import { describe, expect, test } from "vitest";
import {
	app,
	calculation,
	ctx,
	deadlines,
	manual,
	PAGE,
	received,
	setupDeadlines,
} from "../../testing/deadlines.ts";

setupDeadlines();

describe("rotas", () => {
	const post = (url: string, payload: object = {}) =>
		app.inject({ method: "POST", url, payload });

	test("cria, filtra, monta o painel e cumpre", async () => {
		const now = today();
		for (const [title, dueOn] of [
			["Vencido", addDays(now, -2)],
			["De hoje", now],
			["Da semana", addDays(now, 7)],
			["Longe", addDays(now, 8)],
		]) {
			expect((await post("/", { title, dueOn })).statusCode).toBe(201);
		}
		const titles = async (url: string) => {
			const response = await app.inject({ url });
			expect(response.statusCode).toBe(200);
			return response.json().items.map((item: { title: string }) => item.title);
		};
		expect(await titles("/")).toEqual([
			"Vencido",
			"De hoje",
			"Da semana",
			"Longe",
		]);
		expect(await titles("/?overdue=true")).toEqual(["Vencido"]);
		expect(await titles("/?overdue=false&status=proposed")).toEqual([]);
		expect(await titles(`/?status=open,done&from=${now}&to=${now}`)).toEqual([
			"De hoje",
		]);

		const board = (await app.inject({ url: "/board" })).json();
		expect(board).toMatchObject({
			today: now,
			overdue: { total: 1 },
			dueToday: { total: 1 },
			nextSevenDays: { total: 1 },
			toConfirm: { total: 0 },
		});

		const { id, version } = board.dueToday.items[0];
		expect((await post(`/${id}/complete`, { version })).statusCode).toBe(200);
		expect((await post(`/${id}/complete`, { version })).statusCode).toBe(409);
	});

	test("calcula sem gravar e devolve a conta no detalhe", async () => {
		const response = await post("/calculate", calculation);
		expect(response.json()).toMatchObject({
			publishedOn: "2027-03-02",
			startsOn: "2027-03-03",
			dueOn: "2027-03-23",
			// A portaria de 2027 do TJMG ainda não saiu.
			officialCalendar: false,
		});
		expect((await deadlines.listDeadlines.execute(ctx, {}, PAGE)).total).toBe(
			0,
		);
		const created = (
			await post("/", { title: "Contestação", calculation })
		).json();
		const detail = await app.inject({ url: `/${created.id}` });
		expect(detail.statusCode).toBe(200);
		expect(detail.json()).toMatchObject({
			calculation: { input: { days: 15, publishedOn: null } },
		});
	});

	test("o detalhe diz de onde veio a data", async () => {
		const basisOf = async (text: string) =>
			(
				await deadlines.getDeadline.execute(
					ctx,
					(
						await received({ text })
					).first.id,
				)
			).basis;
		expect(await basisOf("Prazo de 15 dias.")).toBe("calculated");
		expect(await basisOf("Cumpra-se em 48 horas.")).toBe("hours");
		expect(await basisOf("Vista às partes.")).toBe("provisional");
		expect(await basisOf("Prazo fatal: 05/03/2027.")).toBe("notice");
		const typed = await deadlines.createDeadline.execute(ctx, manual);
		expect(typed.basis).toBe("typed");
		const { first } = await received({ text: "Vista às partes." });
		const edited = await deadlines.updateDeadline.execute(ctx, first.id, {
			version: first.version,
			dueOn: "2027-03-10",
		});
		expect(edited.basis).toBe("typed");
	});

	test("recusa entrada errada", async () => {
		for (const body of [
			{ ...calculation, days: 0 },
			{ ...calculation, availableOn: "2027-02-30" },
			{ ...calculation, publishedOn: "2027-03-02" },
			{ ...calculation, courtCode: "tjmg" },
			// Ano digitado pela metade
			{ ...calculation, availableOn: "0202-03-01" },
		]) {
			expect((await post("/calculate", body)).statusCode).toBe(400);
		}
		expect(
			(await post("/", { ...manual, dueOn: "0202-03-01" })).statusCode,
		).toBe(400);
		expect((await post("/", { title: "Sem data" })).statusCode).toBe(400);
		expect((await app.inject({ url: `/${randomUUID()}` })).statusCode).toBe(
			404,
		);
	});

	test("mostra os calendários oficiais e os que faltam", async () => {
		const response = await app.inject({ url: "/calendars" });
		expect(response.statusCode).toBe(200);
		const rows: { courtCode: string; year: number; coverage: string }[] =
			response.json();
		const coverageOf = (court: string, year: number) =>
			rows.find((row) => row.courtCode === court && row.year === year)
				?.coverage;
		expect(coverageOf("TJMG", 2027)).toBe("partial");
		expect(coverageOf("TRF6", 2027)).toBe("partial");
		expect(coverageOf("STF", 2027)).toBe("missing");
	});

	test("tarefas e feriados pelas rotas", async () => {
		const task = (await post("/tasks", { title: "Ligar" })).json();
		const renamed = await app.inject({
			method: "PATCH",
			url: `/tasks/${task.id}`,
			payload: { version: task.version, title: "Ligar hoje" },
		});
		expect(renamed.json()).toMatchObject({ title: "Ligar hoje", version: 2 });
		expect(
			(await app.inject({ method: "DELETE", url: `/tasks/${task.id}` }))
				.statusCode,
		).toBe(204);

		const closure = await post("/closures", {
			courtCode: "TJMG",
			startsOn: "2027-06-01",
			endsOn: "2027-06-01",
			kind: "closed",
			reason: "Feriado de teste",
		});
		expect(closure.statusCode).toBe(201);
		expect((await app.inject({ url: "/closures" })).json()).toHaveLength(1);
		const removed = await app.inject({
			method: "DELETE",
			url: `/closures/${closure.json().id}`,
		});
		expect(removed.json()).toEqual({ affectedDeadlineIds: [] });
	});
});
