import { addDays, weekday } from "@rito/module-kit";
import { describe, expect, test } from "vitest";
import { courtYears } from "../closures/calendars/index.ts";
import { easter } from "../closures/calendars/national.ts";
import {
	type CalculationInput,
	calculate,
	type OfficeClosure,
	publicationDate,
} from "./deadline-calculation.ts";

/**
 * Datas conferidas à mão, dia a dia, no calendário. Se um caso quebrar, refaça a conta no papel antes
 * de mudar o valor esperado.
 */

const business = (
	courtCode: string,
	availableOn: string,
	days: number,
	more: Partial<CalculationInput> = {},
) =>
	calculate({
		courtCode,
		availableOn,
		days,
		counting: "business_days",
		...more,
	});

describe("data de publicação", () => {
	test.each([
		// [caso, tribunal, disponibilização, publicação]
		["dia comum: quinta para sexta", "TJMG", "2026-12-10", "2026-12-11"],
		[
			"sexta com ponte e Dia da Justiça (7 e 8/12)",
			"TJMG",
			"2026-12-04",
			"2026-12-09",
		],
		["no TRT3 o dia 7/12 teve expediente", "TRT3", "2026-12-04", "2026-12-07"],
		["disponível em feriado nacional", "TJMG", "2026-11-20", "2026-11-23"],
		["disponível dentro do recesso", "TJMG", "2026-12-22", "2027-01-07"],
		["véspera do recesso", "TJMG", "2026-12-18", "2027-01-07"],
		["último dia útil antes do recesso", "TJMG", "2026-12-17", "2026-12-18"],
		[
			"de 7 a 20/01 há expediente e publicação",
			"TJMG",
			"2027-01-11",
			"2027-01-12",
		],
		["quarta antes do Carnaval", "TJMG", "2027-02-05", "2027-02-11"],
		["véspera da Semana Santa forense", "TJMG", "2027-03-23", "2027-03-29"],
		["Corpus Christi não fecha o TJMG", "TJMG", "2027-05-26", "2027-05-27"],
		[
			"Corpus Christi fechou o TRF6 em 2026",
			"TRF6",
			"2026-06-03",
			"2026-06-05",
		],
		["recesso do TRF6 confirmado em 2027", "TRF6", "2026-12-18", "2027-01-07"],
		[
			"tribunal sem calendário: só feriado nacional",
			"TJSP",
			"2026-12-31",
			"2027-01-04",
		],
	])("%s", (_name, court, availableOn, expected) => {
		expect(publicationDate(court, availableOn).publishedOn).toBe(expected);
	});
});

describe("dias úteis", () => {
	test.each([
		// [caso, tribunal, disponibilização, dias, início, vencimento]
		// 14 a 18/12 = 5; 21, 22, 25 a 29/01 = 12; 1, 2 e 3/02 = 15
		[
			"15 dias atravessando o recesso e o ano",
			"TJMG",
			"2026-12-10",
			15,
			"2026-12-14",
			"2027-02-03",
		],
		// 14 a 18/12 = 5; 21 e 22/01 suspensos na Justiça do Trabalho; 25, 26 e 27/01 = 8
		[
			"8 dias no TRT3, com 21 e 22/01 suspensos",
			"TRT3",
			"2026-12-10",
			8,
			"2026-12-14",
			"2027-01-27",
		],
		[
			"os mesmos 8 dias no TJMG",
			"TJMG",
			"2026-12-10",
			8,
			"2026-12-14",
			"2027-01-25",
		],
		[
			"publicação em janeiro só começa em 21/01",
			"TJMG",
			"2027-01-11",
			1,
			"2027-01-21",
			"2027-01-21",
		],
		[
			"publicação no último dia da suspensão (20/01)",
			"TJMG",
			"2027-01-19",
			1,
			"2027-01-21",
			"2027-01-21",
		],
		[
			"disponível no recesso, 5 dias",
			"TJMG",
			"2026-12-22",
			5,
			"2027-01-21",
			"2027-01-27",
		],
		// 1 a 5/02 = 5; 8, 9 e 10 fechados; 11, 12, 15, 16, 17 = 10
		[
			"Carnaval e Cinzas de 2027 no TJMG",
			"TJMG",
			"2027-01-28",
			10,
			"2027-02-01",
			"2027-02-17",
		],
		// 13/02 = 1; 16, 17 e 18 fechados; 19, 20, 23, 24 = 5
		[
			"Carnaval de 2026 no TJMG",
			"TJMG",
			"2026-02-11",
			5,
			"2026-02-13",
			"2026-02-24",
		],
		// No TST a Quarta-feira de Cinzas é ponto facultativo: conta como dia útil
		[
			"Cinzas facultativa conta, e o prazo vence antes",
			"TST",
			"2026-02-11",
			5,
			"2026-02-13",
			"2026-02-23",
		],
		// 14, 17 a 21, 24 a 28 (com 27 e 28 contados) = 11; 31/05, 1, 2 e 3/06 = 15
		[
			"Corpus Christi de 2027 conta no TJMG",
			"TJMG",
			"2027-05-12",
			15,
			"2027-05-14",
			"2027-06-03",
		],
		[
			"Corpus Christi de 2027 conta no TRT3 (feriado só de cidade)",
			"TRT3",
			"2027-05-12",
			15,
			"2027-05-14",
			"2027-06-03",
		],
		// 22, 25 a 29/05 = 6; 1 a 5/06 = 11; 8 a 11 = 15
		[
			"Corpus Christi de 2026 conta no TJMG",
			"TJMG",
			"2026-05-20",
			15,
			"2026-05-22",
			"2026-06-11",
		],
		[
			"Corpus Christi de 2026 não conta no TRF6",
			"TRF6",
			"2026-05-20",
			15,
			"2026-05-22",
			"2026-06-12",
		],
		// 10, 11, 14, 15 e 16/12
		[
			"sexta antes do Dia da Justiça no TJMG",
			"TJMG",
			"2026-12-04",
			5,
			"2026-12-10",
			"2026-12-16",
		],
		// 9, 10, 11, 14 e 15/12
		[
			"sexta antes do Dia da Justiça no TRT3",
			"TRT3",
			"2026-12-04",
			5,
			"2026-12-09",
			"2026-12-15",
		],
		// 16 e 17/04; 20 e 21 fechados; 22, 23 e 24
		[
			"ponte de Tiradentes de 2026 no TJMG",
			"TJMG",
			"2026-04-14",
			5,
			"2026-04-16",
			"2026-04-24",
		],
		// 9, 10 e 11/11; 12 e 13 suspensos pelo CNJ; 16 e 17
		[
			"suspensão de 12 e 13/11/2026 no TJMG",
			"TJMG",
			"2026-11-05",
			5,
			"2026-11-09",
			"2026-11-17",
		],
		// 11, 12 e 13/08; 14 fechado (o TRT3 trocou o feriado do dia 11 pelo 14); 17
		[
			"Dia do Advogado transferido no TRT3 em 2026",
			"TRT3",
			"2026-08-07",
			4,
			"2026-08-11",
			"2026-08-17",
		],
	])("%s", (_name, court, availableOn, days, startsOn, dueOn) => {
		const result = business(court, availableOn, days);
		expect(result.startsOn).toBe(startsOn);
		expect(result.dueOn).toBe(dueOn);
	});

	test("diz cada dia pulado e o motivo", () => {
		const { skipped } = business("TJMG", "2027-01-28", 10);
		expect(skipped).toEqual([
			{ date: "2027-01-30", reason: "sábado" },
			{ date: "2027-01-31", reason: "domingo" },
			{ date: "2027-02-06", reason: "sábado" },
			{ date: "2027-02-07", reason: "domingo" },
			{ date: "2027-02-08", reason: "Carnaval (calendário do TJMG)" },
			{ date: "2027-02-09", reason: "Carnaval (calendário do TJMG)" },
			{
				date: "2027-02-10",
				reason: "Quarta-feira de Cinzas (calendário do TJMG)",
			},
			{ date: "2027-02-13", reason: "sábado" },
			{ date: "2027-02-14", reason: "domingo" },
		]);
	});

	test("réu preso: dias úteis sem parar no recesso vencem antes", () => {
		// Publicação 18/12 (sexta). Contam 21, 22, 23, 24/12; 25 é feriado; 28/12
		const result = calculate({
			courtCode: "TJMG",
			publishedOn: "2026-12-18",
			days: 5,
			counting: "business_days",
			recess: "runs",
		});
		expect(result.dueOn).toBe("2026-12-28");
	});
});

describe("dias corridos", () => {
	test.each([
		// [caso, publicação, dias, recesso, vencimento]
		// Sexta: começa na segunda (Súmula 310 do STF); 8 a 12/03
		[
			"publicação na sexta começa na segunda",
			"2027-03-05",
			5,
			undefined,
			"2027-03-12",
		],
		// 11 a 15/03, com o fim de semana no meio
		[
			"conta sábado e domingo no meio",
			"2027-03-10",
			5,
			undefined,
			"2027-03-15",
		],
		// 6 a 15/11 (domingo e feriado): segunda, 16
		[
			"vencimento em domingo e feriado",
			"2026-11-05",
			10,
			undefined,
			"2026-11-16",
		],
		// 22 a 26/03, Sexta-feira Santa: segunda, 29
		[
			"vencimento na Sexta-feira Santa",
			"2027-03-19",
			5,
			undefined,
			"2027-03-29",
		],
		// 11/12 a 09/01 (sábado): segunda, 11
		["30 dias sem suspensão", "2026-12-10", 30, "runs", "2027-01-11"],
		// 11 a 19/12 = 9; 21/01 a 10/02 = 30; 10/02 é Cinzas: quinta, 11
		["30 dias com suspensão", "2026-12-10", 30, "suspends", "2027-02-11"],
		// 21 a 25/12 (Natal), 26 e 27 fim de semana: 28. Não espera 07/01.
		[
			"vencimento dentro do recesso usa a data mais cedo",
			"2026-12-18",
			5,
			"runs",
			"2026-12-28",
		],
	] as const)("%s", (_name, publishedOn, days, recess, dueOn) => {
		const result = calculate({
			courtCode: "TJMG",
			publishedOn,
			days,
			counting: "calendar_days",
			recess,
		});
		expect(result.dueOn).toBe(dueOn);
	});
});

describe("prazo em dobro", () => {
	test("dobra e mostra a data sem a dobra", () => {
		// Em dobro, 30 dias a partir de 03/03: 3, 8, 13, 15 (até 23/03); 24 a 26 fechados; 20, 25, 30 = 16/04
		const result = business("TJMG", "2027-03-01", 15, { doubled: true });
		expect(result.dueOn).toBe("2027-04-16");
		expect(result.warnings.join(" ")).toContain(
			"Sem a dobra, vence em 23/03/2027",
		);
	});
});

describe("calendário que falta", () => {
	test("suspensão nacional de 12 e 13/11/2026: vale onde há ato do próprio tribunal", () => {
		// Publicação 06/11. 9, 10 e 11; 12 e 13 suspensos; 16 e 17
		for (const court of ["TRT3", "TST", "TRF6"]) {
			expect(business(court, "2026-11-05", 5).dueOn).toBe("2026-11-17");
		}
		// Sem ato do tribunal: conta os dois dias, vence antes e avisa. 9 a 13/11
		const stj = business("STJ", "2026-11-05", 5);
		expect(stj.dueOn).toBe("2026-11-13");
		expect(stj.warnings.join(" ")).toContain("12/11/2026");
		// Publicação 10/11. 11; 16, 17, 18 e 19
		expect(business("TRF6", "2026-11-09", 5).dueOn).toBe("2026-11-19");
	});

	test("TRF6 de 2027: conta o Carnaval como útil, vence antes e avisa", () => {
		// 1 a 5 e 8 a 12/02
		const result = business("TRF6", "2027-01-28", 10);
		expect(result.dueOn).toBe("2027-02-12");
		expect(result.officialCalendar).toBe(false);
		const text = result.warnings.join(" ");
		expect(text).toContain("calendário oficial do TRF6 para 2027");
		expect(text).toContain("Carnaval (08/02/2027)");
		expect(text).toContain("Quarta-feira de Cinzas (10/02/2027)");
	});

	test("basta um ano faltando para a conta não ser oficial", () => {
		expect(business("TRF6", "2026-12-10", 5).officialCalendar).toBe(true);
		const crossing = business("TRF6", "2026-12-10", 15);
		expect(crossing.dueOn).toBe("2027-02-03");
		expect(crossing.officialCalendar).toBe(false);
	});

	test("nenhum calendário de 2028 vale como oficial", () => {
		const result = business("TJMG", "2027-12-10", 15);
		expect(result.officialCalendar).toBe(false);
	});

	test("calendário parcial do TJMG de 2027: só avisa quando pode mudar a data", () => {
		const march = business("TJMG", "2027-03-01", 15);
		expect(march.officialCalendar).toBe(false);
		expect(march.warnings).toEqual([]);
		// 6/09 fica entre o domingo e o feriado de terça, 7/09
		const september = business("TJMG", "2027-08-31", 5).warnings.join(" ");
		expect(september).toContain("calendário oficial do TJMG para 2027");
		expect(september).toContain("ponte de feriado (06/09/2027)");
	});

	test("a dúvida de Corpus Christi aparece no aviso", () => {
		const result = business("TJMG", "2027-05-12", 15);
		expect(result.warnings.join(" ")).toContain("Corpus Christi (27/05/2027)");
	});

	test("sem calendário a data nunca fica depois da oficial", () => {
		for (const { courtCode, year, coverage } of courtYears) {
			if (coverage !== "official") continue;
			for (let day = 0; day < 365; day++) {
				const availableOn = addDays(`${year}-01-01`, day);
				for (const days of [1, 5, 15]) {
					for (const counting of ["business_days", "calendar_days"] as const) {
						const input = { availableOn, days, counting };
						const official = calculate({ courtCode, ...input });
						const unknown = calculate({ courtCode: "TJZZ", ...input });
						expect(unknown.dueOn <= official.dueOn).toBe(true);
					}
				}
			}
		}
	}, 60_000);
});

test("em dias úteis, nunca começa nem vence em fim de semana, feriado nacional ou suspensão", () => {
	for (let day = 0; day < 730; day++) {
		const result = business("TJMG", addDays("2026-01-01", day), 7);
		const skipped = new Set(result.skipped.map((item) => item.date));
		for (const date of [result.startsOn, result.dueOn]) {
			expect([0, 6]).not.toContain(weekday(date));
			expect(date.slice(5) >= "12-20" || date.slice(5) <= "01-20").toBe(false);
			expect(skipped.has(date)).toBe(false);
		}
		let counted = 0;
		for (
			let date = result.startsOn;
			date <= result.dueOn;
			date = addDays(date, 1)
		) {
			if (!skipped.has(date)) counted++;
		}
		expect(counted).toBe(7);
	}
});

describe("feriado cadastrado pelo escritório", () => {
	const closure: OfficeClosure = {
		startsOn: "2027-03-08",
		endsOn: "2027-03-08",
		kind: "closed",
		reason: "Aniversário da cidade",
		locality: null,
	};

	test("adia o prazo e aparece identificado", () => {
		// 4, 5, 8, 9 e 10/03; com o dia 8 fechado, 11/03
		expect(business("TJMG", "2027-03-02", 5).dueOn).toBe("2027-03-10");
		const input = {
			courtCode: "TJMG",
			availableOn: "2027-03-02",
			days: 5,
			counting: "business_days",
		} as const;
		const result = calculate(input, [closure]);
		expect(result.dueOn).toBe("2027-03-11");
		expect(result.skipped).toContainEqual({
			date: "2027-03-08",
			reason: "Aniversário da cidade (cadastrado pelo escritório)",
		});
		expect(result.warnings.join(" ")).toContain("cadastrados pelo escritório");
	});

	test("feriado de uma cidade não adia prazo de outra", () => {
		const local = [{ ...closure, locality: "São João del-Rei" }];
		const input = {
			courtCode: "TJMG",
			availableOn: "2027-03-02",
			days: 5,
			counting: "business_days",
		} as const;
		const other = calculate({ ...input, locality: "Uberaba" }, local);
		expect(other.dueOn).toBe("2027-03-10");
		expect(other.warnings.join(" ")).toContain("Não usei feriados locais");
		expect(calculate(input, local).dueOn).toBe("2027-03-10");
		expect(
			calculate({ ...input, locality: "sao joao del-rei" }, local).dueOn,
		).toBe("2027-03-11");
	});

	test("suspensão de prazo não impede a publicação", () => {
		const suspended = [{ ...closure, kind: "suspended" as const }];
		const result = calculate(
			{
				courtCode: "TJMG",
				availableOn: "2027-03-05",
				days: 1,
				counting: "business_days",
			},
			suspended,
		);
		expect(result.publishedOn).toBe("2027-03-08");
		expect(result.dueOn).toBe("2027-03-09");
	});
});

test("exige uma, e só uma, data de partida", () => {
	const base = {
		courtCode: "TJMG",
		days: 5,
		counting: "business_days",
	} as const;
	expect(() => calculate(base)).toThrow("só uma delas");
	expect(() =>
		calculate({
			...base,
			availableOn: "2027-03-01",
			publishedOn: "2027-03-02",
		}),
	).toThrow("só uma delas");
});

describe("recesso: o aviso traz as duas datas", () => {
	const input = {
		courtCode: "TJMG",
		publishedOn: "2026-12-10",
		days: 15,
		counting: "calendar_days" as const,
	};
	// Sem parar: 11 a 25/12 e, como dia 25 é feriado (sexta), vai para segunda, 28.
	// Parando: 11 a 19/12 são 9 dias; faltam 6, de 21 a 26/01 (terça).
	const both = ["vence em 28/12/2026", "vence em 26/01/2027"];

	test("dias corridos usam a mais cedo", () => {
		const result = calculate(input);
		expect(result.dueOn).toBe("2026-12-28");
		for (const text of both) {
			expect(result.warnings.join(" ")).toContain(text);
		}
		expect(result.warnings.join(" ")).toContain("Usei 28/12/2026");
	});

	test("quem pede a suspensão também vê as duas", () => {
		const result = calculate({ ...input, recess: "suspends" });
		expect(result.dueOn).toBe("2027-01-26");
		for (const text of both) {
			expect(result.warnings.join(" ")).toContain(text);
		}
	});

	test("prazo que acaba antes do recesso não ganha o aviso", () => {
		const result = calculate({ ...input, days: 5 });
		expect(result.dueOn).toBe("2026-12-15");
		expect(result.warnings.join(" ")).not.toContain("recesso");
	});
});

test("avisa sobre recesso, férias dos ministros e publicação em dia fechado", () => {
	expect(business("TJMG", "2026-12-10", 15).warnings.join(" ")).toContain(
		"réu preso",
	);
	expect(business("STJ", "2027-06-28", 15).warnings.join(" ")).toContain(
		"férias dos ministros",
	);
	const sunday = calculate({
		courtCode: "TJMG",
		publishedOn: "2027-03-07",
		days: 5,
		counting: "business_days",
	});
	expect(sunday.warnings.join(" ")).toContain("dia sem expediente: domingo");
});

describe("dados dos calendários", () => {
	test("Páscoa confere com datas conhecidas", () => {
		expect([2024, 2025, 2026, 2027, 2028].map(easter)).toEqual([
			"2024-03-31",
			"2025-04-20",
			"2026-04-05",
			"2027-03-28",
			"2028-04-16",
		]);
	});

	test("cada ano tem fonte oficial, dias do próprio ano e sem repetição", () => {
		for (const entry of courtYears) {
			expect(entry.sources.length).toBeGreaterThan(0);
			for (const source of entry.sources) {
				expect(source.url).toMatch(/^https:\/\//);
			}
			const dates = entry.days.map((day) => day.date);
			expect(new Set(dates).size).toBe(dates.length);
			for (const date of dates) {
				expect(date.startsWith(`${entry.year}-`)).toBe(true);
			}
		}
	});
});
