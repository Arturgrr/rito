import { expect, test } from "vitest";
import { readZip } from "../../testing/documents-office.ts";
import { normalizeContent, parseContent } from "./content.ts";
import {
	hideAgentText,
	hidePersonText,
	revealPersonalData,
} from "./personal-data.ts";
import { renderDocx } from "./render-docx.ts";
import { renderHtml } from "./render-html.ts";
import { toStoredContent } from "./stored-content.ts";

test("texto, campo e cadastro saem escapados na prévia", () => {
	const html = renderHtml(
		'# <script>alert(1)</script>\n\n<img src=x onerror="a()"> [x](javascript:a) {{cliente.nome}}',
		{ "cliente.nome": '<b onclick="x">**Ana**</b>' },
	);
	expect(html).not.toMatch(/<(script|img|a|b)\b/);
	expect(html).toContain("<h1>&lt;script&gt;alert(1)&lt;/script&gt;</h1>");
	// O valor do cadastro é texto puro: asteriscos dele não viram negrito.
	expect(html).toContain("&lt;b onclick=&quot;x&quot;&gt;**Ana**&lt;/b&gt;");
});

test("formatação, alinhamento, citação e itens com o número que a pessoa escreveu", () => {
	const html = renderHtml(
		[
			"[centro] **PETIÇÃO** __final__",
			"",
			"da ___ Vara, 5 * 3 e \\*literal\\*",
			"segunda linha",
			"> citação",
			"> longa",
			"3. três",
			"5. *cinco*",
			"a) alínea",
			"---",
			"fim",
		].join("\n"),
		{},
	);
	expect(html).toBe(
		[
			'<p class="align-center"><strong>PETIÇÃO</strong> <u>final</u></p>',
			'<p class="align-justify">da ___ Vara, 5 * 3 e *literal*<br>segunda linha</p>',
			"<blockquote>citação<br>longa</blockquote>",
			'<ul class="items"><li><span class="marker">3.</span> três</li><li><span class="marker">5.</span> <em>cinco</em></li><li><span class="marker">a)</span> alínea</li></ul>',
			'<hr class="page-break">',
			'<p class="align-justify">fim</p>',
		].join("\n"),
	);
});

test("campo desconhecido ou mal fechado é recusado, em vez de sair impresso na peça", () => {
	expect(() => normalizeContent("{{cliente.senha}}")).toThrow(/não existe/);
	expect(() => normalizeContent("{{constructor}}")).toThrow(/não existe/);
	expect(() => normalizeContent("{{cliente.nome}")).toThrow(/mal escrito/);
	expect(() => normalizeContent("cliente.nome}}")).toThrow(/mal escrito/);
	expect(parseContent("**{{ cliente.nome }}**").fields).toEqual([
		"cliente.nome",
	]);
});

test("texto hostil com muitos sinais soltos é lido rápido", () => {
	const started = process.cpuUsage();
	parseContent("*a **b __c \\ _ {".repeat(18_000));

	expect(process.cpuUsage(started).user / 1000).toBeLessThan(2_000);
});

const hide = (text: string) => {
	const { content, added } = hidePersonText(text, new Map());
	const order = [...new Set(content.match(/oculto\.\w+/g))];
	return {
		content: content.replace(
			/\{\{(oculto\.\w+)\}\}/g,
			(_marker, id: string) => `#${order.indexOf(id) + 1}`,
		),
		revealed: revealPersonalData(content, added),
		values: [...added.values()],
	};
};

test("CPF, CNPJ e RG do texto ficam ocultos e a pessoa vê o texto igual", () => {
	const source =
		"CPF 111.444.777-35, 11144477735, CNPJ 12.ABC.345/01DE-35, RG nº MG-12.345.678. " +
		"Processo 0000001-23.2024.8.13.0024, R$ 1.234.567,89, CPF 111.444.777-35.";
	const { content, revealed } = hide(source);
	expect(content).toBe(
		"CPF #1, #2, CNPJ #3, RG nº #4. " +
			"Processo 0000001-23.2024.8.13.0024, R$ 1.234.567,89, CPF #1.",
	);
	expect(revealed).toBe(source);
});

test("trechos sobrepostos viram um só, sem sobrar pedaço de número", () => {
	const known = new Map([
		["a", "1212121"],
		["b", "12345"],
	]);
	const { content, added } = hidePersonText(
		"121212121 e 123.456.789-09, 12345678909",
		known,
	);
	expect(content.replace(/\{\{oculto\.\w+\}\}/g, "#")).toBe("# e #, #");
	expect([...added.values()]).toEqual([
		"121212121",
		"123.456.789-09",
		"12345678909",
	]);
});

test("telefone e e-mail do texto ficam ocultos do agente", () => {
	for (const value of [
		"(31) 99999-8888",
		"(31)3333-4444",
		"+55 (31) 99999-8888",
		"+55 31 99999-8888",
		"+5531999998888",
		"31 99999-8888",
		"99999-8888",
		"31999998888",
		"maria.exemplo+casa@mail.example.com",
		"maria\\_exemplo@example.com",
	]) {
		const source = `Contato: ${value}, conforme fls. 10.`;
		expect(hide(source)).toEqual({
			content: "Contato: #1, conforme fls. 10.",
			revealed: source,
			values: [value],
		});
	}
	const source =
		"Tel.: 3333-4444, telefone 31 3333 4444, RG 1234567, e-mail a@example.com, CPF 111.444.777-35.";
	const { content, revealed } = hide(source);
	expect(content).toBe("Tel.: #1, telefone #2, RG #3, e-mail #4, CPF #5.");
	expect(revealed).toBe(source);
});

test("processo, data, dinheiro, lei, OAB, CEP e campo não são confundidos com dado pessoal", () => {
	const source = [
		"Processo 0000001-23.2024.8.13.0024 e 00000012320248130024",
		"autos 5099999-88.2024.8.13.0024, fls. 1234-1240, biênio 2024-2025",
		"em 28/12/2026, 28.12.2026 e 2026-12-28, às 14:00",
		"R$ 1.234.567,89, R$ 99999,88 e R$ 912345678,00",
		"Lei 13.105/2015, art. 1.022, Súmula 297, OAB/MG 123.456, CEP 30130-000",
		"{{cliente.email}} {{cliente.telefone}} @ {{cliente.nome}}",
	].join("\n");
	expect(hide(source)).toMatchObject({ content: source, values: [] });
});

test("texto hostil não trava a busca por dado pessoal", () => {
	const started = process.cpuUsage();
	for (const piece of [
		"a.",
		"a@a.",
		"9 ",
		"(31) 9",
		"RG ",
		"tel ",
		"{{oculto.",
	]) {
		hidePersonText(piece.repeat(200_000 / piece.length), new Map());
	}
	const many = Array.from({ length: 5_000 }, (_, index) =>
		String(10_000_000_000 + index * 7_919),
	);
	const known = new Map(many.map((value, index) => [String(index), value]));
	hidePersonText(many.join(" e "), known);
	expect(process.cpuUsage(started).user / 1000).toBeLessThan(3_000);
});

/** Tempo de processador, não de relógio: com a máquina ocupada o relógio reprova à toa. */
const elapsed = (work: () => void) =>
	Math.min(
		...Array.from({ length: 5 }, () => {
			const started = process.cpuUsage();
			work();
			return process.cpuUsage(started).user / 1000;
		}),
	);
const phones = (count: number) =>
	Array.from({ length: count }, (_, index) => `9${1000 + index}-8888`).join(
		" ",
	);

test("texto de agente feito para travar o servidor é recusado logo", () => {
	const document = {
		hidden: new Map([["1a2b3c4d", "111.444.777-35"]]),
		latestContent: "",
		agentWrote: false,
	};
	const save = (text: string) => toStoredContent(text, "agent", document);
	const marker = "{{oculto.1a2b3c4d}}";
	const tooMany = { code: "invalid_input" };
	for (const text of [
		phones(8_000) + marker.repeat(5_000),
		phones(8_000) + marker.repeat(900),
		phones(101),
		marker.repeat(1_001),
		`RG 12345 ${"12345 ".repeat(30_000)}`,
	]) {
		const time = elapsed(() =>
			expect(() => save(text)).toThrow(expect.objectContaining(tooMany)),
		);
		expect(time).toBeLessThan(200);
	}
	const largest = `${phones(100)}${marker.repeat(1_000)}${"9 a@ 1234-".repeat(17_000)}`;
	expect(elapsed(() => save(largest))).toBeLessThan(200);
});

test("o id novo nunca é o de um valor que o documento já tem", () => {
	const known = new Map([["1a2b3c4d", "111.444.777-35"]]);
	const { content, added } = hideAgentText("CPF 111.444.777-35", known);
	expect([...added.values()]).toEqual(["111.444.777-35"]);
	expect(content).not.toContain("1a2b3c4d");
});

test(".docx é um ZIP válido, em A4, com o texto e o aviso do que falta", async () => {
	const data = await renderDocx({
		title: "Petição",
		content:
			"# DOS FATOS\n\nA autora {{cliente.nome}} & outros, CPF {{cliente.documento}}.\n\n> citação\n\n---\n\n1. pedido",
		values: { "cliente.nome": "Maria <Exemplo>" },
		draft: true,
	});
	const entries = readZip(data);
	const body = entries.get("word/document.xml") ?? "";
	expect(entries.has("[Content_Types].xml")).toBe(true);
	expect(body).toContain("DOS FATOS");
	expect(body).toContain("Maria &lt;Exemplo&gt;");
	expect(body).toContain("[PREENCHER: CPF ou CNPJ do cliente]");
	expect(body).toMatch(/<w:pgSz w:w="1190[56]" w:h="1683[78]"/);
	expect(body).toMatch(
		/w:top="170[01]" w:right="113[34]" w:bottom="113[34]" w:left="170[01]"/,
	);
	expect(body).toContain('<w:jc w:val="both"/>');
	expect(body).toContain('w:line="360"');
	expect(body.match(/<w:pageBreakBefore\/>/g)).toHaveLength(1);
	// Negrito desligado no trecho anularia o negrito do estilo de título.
	expect(body).not.toContain('<w:b w:val="false"/>');
	const header = [...entries].find(([name]) => /header\d*\.xml$/.test(name));
	expect(header?.[1]).toContain("RASCUNHO");
});
