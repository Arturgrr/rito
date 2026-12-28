import { describe, expect, test } from "vitest";
import { parseNotice as parse } from "./notice-parser.ts";
import { type Proposal, readProposals } from "./notice-proposals.ts";

const parseNotice = (text: string) => parse(text, "", "2027-03-01");
const terms = (text: string) =>
	parseNotice(text).findings.map((finding) => [
		finding.kind,
		finding.amount,
		finding.counting,
	]);

describe("acha o prazo no texto", () => {
	test.each([
		["Prazo de 15 (quinze) dias.", ["days", 15, null]],
		["no prazo de quinze dias úteis", ["days", 15, "business_days"]],
		["no prazo de 05 (cinco) dias corridos", ["days", 5, "calendar_days"]],
		[
			"em 10 dias contínuos, sob pena de preclusão",
			["days", 10, "calendar_days"],
		],
		["prazo comum de vinte e cinco dias", ["days", 25, null]],
		["prazo de cento e vinte (120) dias", ["days", 120, null]],
		["PRAZO: 8 DIAS", ["days", 8, null]],
		["prazo de 15(quinze)dias,em dias úteis", ["days", 15, "business_days"]],
		["no prazo do art. 335 do CPC, de 15 dias", ["days", 15, null]],
		["Cumpra-se em 48 horas.", ["hours", 48, null]],
		["prazo de quarenta e oito (48) horas", ["hours", 48, null]],
		["no prazo de 24h", ["hours", 24, null]],
		["manifeste-se no quinquídio legal", ["days", 5, null]],
		["recorrer no decêndio", ["days", 10, null]],
		["no prazo legal, apresentar contrarrazões", ["unclear", 0, null]],
		["no prazo de 2 (dois) meses", ["unclear", 0, null]],
		["pagar até o dia 15/03/2027", ["date", 0, null]],
	])("%s", (text, expected) => {
		expect(terms(text)).toEqual([expected]);
	});

	test("HTML, entidades, quebras e espaços estranhos não atrapalham", () => {
		const text =
			"<p>Intime-se&nbsp;para, no <b>prazo</b>\n\tde 15&#160;(<i>quinze</i>)\u00a0 dias &uacute;teis,<br/>apresentar contesta&ccedil;&atilde;o.</p>";
		const [finding] = parseNotice(text).findings;
		expect(finding).toMatchObject({
			amount: 15,
			counting: "business_days",
			act: "Contestação",
		});
		expect(finding?.excerpt).toBe(
			"Intime-se para, no prazo de 15 ( quinze ) dias úteis, apresentar contestação.",
		);
	});

	test("mais de um prazo no mesmo texto", () => {
		expect(
			terms(
				"Ao autor para réplica em 15 dias. Após, às partes para especificar provas no prazo de 5 dias.",
			),
		).toEqual([
			["days", 15, null],
			["days", 5, null],
		]);
	});

	test("número diferente do extenso: usa o menor e avisa", () => {
		const [finding] = parseNotice("no prazo de 15 (dez) dias").findings;
		expect(finding?.amount).toBe(10);
		expect(finding?.warnings.join(" ")).toContain("não batem");
	});

	test("faixa de dias: usa o menor e avisa", () => {
		const [finding] = parseNotice(
			"prazo de 5 (cinco) a 10 (dez) dias",
		).findings;
		expect(finding?.amount).toBe(5);
		expect(finding?.warnings.join(" ")).toContain("mais de um número");
	});

	test("dobro, sucessivo e outro início viram aviso, sem mudar a conta", () => {
		const [finding] = parseNotice(
			"no prazo sucessivo de 10 dias, em dobro, contados da juntada do laudo",
		).findings;
		expect(finding?.amount).toBe(10);
		const text = finding?.warnings.join(" ");
		expect(text).toContain("NÃO foi dobrada");
		expect(text).toContain("sucessivo");
		expect(text).toContain("outro início");
	});
});

describe("não confunde outros números com prazo", () => {
	test.each([
		"Condeno ao pagamento de 10 dias-multa.",
		"pena de 30 dias de detenção",
		"Audiência às 14 horas na sala 3.",
		"Tomar ciência da sentença de ID a1b2c3d e do despacho de ID 9f8e15d.",
		"Processo 5001234-56.2026.8.13.0024, art. 5 da lei.",
	])("%s", (text) => {
		expect(terms(text)).toEqual([]);
	});

	test("tempo que já passou não é sobra; número sem explicação é", () => {
		const past = parseNotice("O autor trabalhou há 90 dias na empresa.");
		expect(past).toMatchObject({ findings: [], mustReview: false });
		const odd = parseNotice("Entregue até às 18h. Recurso em 15 dias.");
		expect(odd.mustReview).toBe(true);
		expect(odd.warnings.join(" ")).toContain("18h");
	});
});

test("texto hostil não trava a leitura", () => {
	// Tempo de processador, não de relógio: com a máquina ocupada o relógio reprova à toa.
	const started = process.cpuUsage();
	parseNotice("<".repeat(100_000));
	parseNotice(`prazo ${"de ".repeat(60_000)}`);
	parseNotice(`${"vinte e ".repeat(25_000)}dias`);
	parseNotice(`15 (${" ".repeat(150_000)}`);
	parseNotice("<style>".repeat(28_000));
	parseNotice("&#1;".repeat(50_000));
	expect(process.cpuUsage(started).user / 1000).toBeLessThan(3000);
}, 30_000);

describe("propostas", () => {
	const notice = (text: string, more = {}) => ({
		courtCode: "TJMG",
		availableOn: "2027-03-01",
		publishedOn: "2027-03-02",
		kind: "Intimação",
		court: "1ª Vara Cível",
		text,
		republicationOf: null,
		...more,
	});
	const propose = (text: string, more = {}, criminalCase = false) =>
		readProposals(notice(text, more))({ criminalCase, closures: [] });

	/** O que a tela mostra: os avisos do texto e os da conta. */
	const warningsOf = (proposal: Proposal | undefined) =>
		[
			...(proposal?.warnings ?? []),
			...(proposal?.calculation?.result.warnings ?? []),
		].join(" ");

	test("cível: dias úteis; só avisa se o prazo pode não ser do processo", () => {
		// 3, 4, 5 / 8 a 12 / 15 a 19 / 22 e 23
		const [proposal] = propose("no prazo de 15 dias, apresentar contestação");
		expect(proposal).toMatchObject({
			title: "Contestação: 15 dias úteis",
			dueOn: "2027-03-23",
		});
		expect(proposal?.calculation?.result.alternative?.dueOn).toBe("2027-03-17");
		expect(warningsOf(proposal)).toBe("");
		const [payment] = propose("no prazo de 15 dias, pagar o acordo");
		expect(warningsOf(payment)).toContain("Contei em dias úteis");
	});

	test("matéria penal: dias corridos, com a outra data no aviso", () => {
		// Corridos: 3 a 17/03. Úteis: 23/03.
		for (const proposal of [
			propose("no prazo de 15 dias", { court: "2ª Vara Criminal" })[0],
			propose("no prazo de 15 dias", {}, true)[0],
			propose("medida da Lei Maria da Penha. Prazo de 15 dias.")[0],
		]) {
			expect(proposal?.dueOn).toBe("2027-03-17");
			expect(warningsOf(proposal)).toContain("23/03/2027");
		}
	});

	test("sem prazo no texto: cria item para analisar, com data curta", () => {
		const [proposal, ...others] = propose("Vista às partes da decisão.");
		expect(others).toEqual([]);
		expect(proposal).toMatchObject({
			title: "Analisar publicação (Intimação)",
			dueOn: "2027-03-03",
			calculation: { term: { kind: "provisional" } },
		});
		expect(propose("")).toHaveLength(1);
	});

	test.each([
		"Defiro a suspensão do processo pelo prazo de 180 dias. Intimem-se.",
		"Defiro a suspensão pelo prazo de 10 dias. Intimem-se.",
		"Alvará válido pelo prazo de 90 dias.",
		"Pagar até o dia 15/12/2027.",
	])("prazo longo ou duvidoso não esconde a publicação: %s", (text) => {
		const proposals = propose(text);
		expect(proposals).toHaveLength(2);
		expect(proposals[1]).toMatchObject({
			title: "Analisar publicação (Intimação)",
			dueOn: "2027-03-03",
		});
	});

	test("sem dizer o tipo de dia, mostra também a data em dias corridos", () => {
		// 3/03 + 29 = 1/04 (quinta); a Semana Santa acabou em 26/03
		const [proposal] = propose("pagamento do acordo em 30 dias");
		expect(warningsOf(proposal)).toContain("vence em 01/04/2027");
	});

	test("a data provisória não espera o fim do recesso", () => {
		const [proposal] = propose("Ciência.", {
			availableOn: "2026-12-21",
			publishedOn: "2027-01-07",
		});
		expect(proposal?.dueOn).toBe("2026-12-23");
	});

	test.each([
		// [horas, disponível, vencimento]
		// Publicação terça 02/03: quarta, quinta
		[24, "2027-03-01", "2027-03-03"],
		[48, "2027-03-01", "2027-03-04"],
		// Publicação sexta 05/03: 48 h acabam no domingo; o primeiro dia útil é segunda
		[48, "2027-03-04", "2027-03-08"],
		// Publicação quinta 04/03: 72 h acabam no domingo; o último dia útil antes é sexta
		[72, "2027-03-03", "2027-03-05"],
		// Menos de um dia: vence no dia da publicação
		[2, "2027-03-01", "2027-03-02"],
	])("%i horas, disponível em %s", (hours, availableOn, dueOn) => {
		const [proposal] = propose(`no prazo de ${hours} horas`, {
			availableOn,
			// Longe, para valer a publicação calculada pelo Rito.
			publishedOn: "2027-12-31",
		});
		expect(proposal?.dueOn).toBe(dueOn);
		expect(warningsOf(proposal)).toContain("minuto a minuto");
	});

	test("republicação avisa que o prazo anterior continua como está", () => {
		const [proposal] = propose("no prazo de 5 dias", {
			republicationOf: "0197f3f0-0000-7000-8000-000000000001",
		});
		expect(warningsOf(proposal)).toContain("Republicação");
	});

	test("data antiga no texto não vira prazo vencido", () => {
		const [proposal] = propose("contrato válido até 10/01/2020");
		expect(proposal?.title).toContain("Analisar publicação");
		expect(warningsOf(proposal)).toContain("10/01/2020");
	});

	test("publicação informada antes da calculada: usa a mais cedo", () => {
		// 4/12 (sexta): o Rito calcula 9/12 no TJMG; a fonte disse 7/12. Conta 9, 10, 11, 14 e 15.
		const [proposal] = propose("no prazo de 5 dias úteis", {
			availableOn: "2026-12-04",
			publishedOn: "2026-12-07",
		});
		expect(proposal?.dueOn).toBe("2026-12-15");
	});

	test("penal com 'dias úteis' no texto: usa a mais cedo e mostra as duas", () => {
		const [proposal] = propose("Recurso no prazo de 15 dias úteis.", {
			court: "1ª Vara Criminal",
		});
		expect(proposal?.dueOn).toBe("2027-03-17");
		expect(proposal?.calculation?.result.alternative).toMatchObject({
			dueOn: "2027-03-23",
			counting: "business_days",
		});
		expect(warningsOf(proposal)).toContain("mas o texto diz dias úteis");
		expect(warningsOf(proposal)).toContain("em dias úteis, em 23/03/2027");
	});

	test.each([
		"Recebo a denúncia.",
		"Cite-se o acusado para resposta à acusação.",
		"Habeas corpus denegado.",
		"Sentenciado em regime fechado.",
		"Réu preso.",
		"Deferida medida protetiva.",
		"Vara de Tóxicos.",
		"Violência contra a mulher.",
		"Execução da pena.",
		"Vara de Execuções Penais.",
	])("sinal penal: %s", (sign) => {
		const [proposal] = propose(`${sign} Prazo de 15 dias.`);
		expect(proposal?.dueOn).toBe("2027-03-17");
	});

	test.each([
		"Impugne o preço da avaliação.",
		"Execução de título extrajudicial.",
		"Vara de Execuções Fiscais.",
		"Cláusula penal do contrato.",
	])("não é sinal penal: %s", (text) => {
		const [proposal] = propose(`${text} Prazo de 15 dias.`);
		expect(proposal?.dueOn).toBe("2027-03-23");
	});

	test("contradição com a unidade dentro do parêntese: usa o menor e avisa", () => {
		const [proposal] = propose("no prazo de 5 (dez dias)");
		expect(proposal?.dueOn).toBe("2027-03-09");
		expect(warningsOf(proposal)).toContain("não batem");
	});

	test("prazo antes da audiência: conta para trás, ou fica provisório sem a data", () => {
		// Até 18/03: 17, 16, 15, 12 e 11
		const [known] = propose(
			"Rol de testemunhas em até 5 dias úteis antes da audiência designada para 18/03/2027.",
		);
		expect(known).toMatchObject({ dueOn: "2027-03-11", calculation: null });
		const [late] = propose(
			"Quesitos em 10 dias antes da perícia designada para 08/03/2027.",
		);
		expect(late?.dueOn).toBe("2027-03-03");
		expect(warningsOf(late)).toContain("Trate como urgente");
		const [unknown] = propose("Quesitos até 10 dias antes da perícia.");
		expect(unknown?.dueOn).toBe("2027-03-03");
		expect(warningsOf(unknown)).toContain("não achou a data dele");
	});

	test("sem saber a área do caso: supõe a data mais cedo", () => {
		const [proposal] = readProposals(notice("Prazo de 15 dias úteis."))({
			criminalCase: null,
			closures: [],
		});
		expect(proposal?.dueOn).toBe("2027-03-17");
		expect(warningsOf(proposal)).toContain("Não consegui consultar o caso");
	});

	test.each([
		"Pronunciada a prescrição intercorrente.",
		"Cite-se o denunciado à lide.",
		"Houve denúncia do contrato de locação.",
		"Sob pena de prisão civil.",
		"A ré é acusada de falha na prestação do serviço.",
	])("palavra parecida com penal: %s", (text) => {
		const [proposal] = propose(`${text} Prazo de 15 dias.`);
		expect(proposal?.dueOn).toBe("2027-03-23");
		expect(warningsOf(proposal)).not.toContain("penal");
	});

	test("prazo reduzido: avisa que a data não foi reduzida", () => {
		const [proposal] = propose("Prazo de 15 dias, reduzido à metade.");
		expect(warningsOf(proposal)).toContain("pode vencer antes");
	});

	test("dia e mês que acabaram de passar: item provisório, não o ano que vem", () => {
		const [proposal, ...others] = propose("Pagar as custas até 26/02.");
		expect(others).toEqual([]);
		expect(proposal).toMatchObject({
			title: "Conferir prazo: Pagamento",
			dueOn: "2027-03-03",
		});
		expect(warningsOf(proposal)).toContain("acabou de passar");
	});

	test("ordem sem prazo ao lado de prazo entendido: um aviso com a frase, sem item novo", () => {
		for (const [text, quote] of [
			["Regularize a representação.", "Regularize a representação"],
			[
				"Junte o rol na forma do art. 357, § 4º, do CPC.",
				"Junte o rol na forma do art. 357, § 4º, do CPC",
			],
			["O autor deverá juntar a procuração.", "deverá juntar"],
			["Intime-se para recolher as custas.", "para recolher"],
		] as const) {
			const proposals = propose(`${text} Contestação no prazo de 15 dias.`);
			expect(proposals).toHaveLength(1);
			const warnings = proposals[0]?.warnings ?? [];
			expect(warnings).toHaveLength(1);
			expect(warnings[0]).toContain("sem dizer o prazo");
			expect(warnings[0]).toContain(quote);
		}
	});

	test.each([
		"Regularize a representação. Prazo de 15 dias.",
		"Regularize a representação. Em 15 dias, sob pena de extinção.",
		"Regularize a representação. 15 dias para contestar.",
		"No prazo de 15 dias: a) junte procuração; b) comprove a renda.",
		"Intimem-se. Cumpra-se. Contestação no prazo de 15 dias.",
	])("ordem com prazo ao lado não ganha aviso: %s", (text) => {
		for (const proposal of propose(text)) {
			expect(warningsOf(proposal)).not.toContain("sem dizer o prazo");
		}
	});

	test("o que sobrou do texto aparece uma vez só, no item para analisar", () => {
		const proposals = propose(
			"Contestação em 15 dias. Réplica em 10 dias. Entregue até às 18h.",
		);
		expect(
			proposals.filter((item) => warningsOf(item).includes("18h")),
		).toMatchObject([{ title: "Analisar publicação (Intimação)" }]);
	});

	test("data provisória e prazo em horas não falam em recesso", () => {
		for (const text of ["Vista às partes.", "Cumpra-se em 48 horas."]) {
			const [proposal] = propose(text, {
				availableOn: "2026-12-18",
				publishedOn: "2026-12-18",
			});
			expect(warningsOf(proposal)).not.toContain("recesso");
		}
	});
});

test("200 KB de texto hostil ou comum não seguram o servidor", () => {
	for (const part of [
		"5 dias antes 10/03/2027 ",
		"prazo de 5 dias ",
		"no prazo do art. 5 ",
		"considera-se publica ",
		"Regularize a representação; ",
		"concedo ao autor a parte ",
	]) {
		const text = part.repeat(Math.ceil(200_000 / part.length));
		const started = process.cpuUsage();
		readProposals({
			courtCode: "TJMG",
			availableOn: "2027-03-01",
			publishedOn: "2027-03-02",
			kind: "",
			court: "",
			text,
			republicationOf: null,
		})({ criminalCase: false, closures: [] });
		expect(process.cpuUsage(started).user / 1000, part).toBeLessThan(2000);
	}
}, 30_000);
