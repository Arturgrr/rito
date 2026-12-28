import { expect, test } from "vitest";
import { readZip } from "../test-support.ts";
import { normalizeContent, parseContent } from "./content.ts";
import { hidePersonalData, restorePersonalData } from "./personal-data.ts";
import { renderDocx } from "./render-docx.ts";
import { renderHtml } from "./render-html.ts";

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
	const started = performance.now();
	parseContent("*a **b __c \\ _ {".repeat(18_000));

	expect(performance.now() - started).toBeLessThan(2_000);
});

test("CPF, CNPJ e RG do texto ficam ocultos e voltam quando o agente devolve o texto", () => {
	const source =
		"CPF 111.444.777-35, 11144477735, CNPJ 12.ABC.345/01DE-35, RG nº MG-12.345.678. " +
		"Processo 0000001-23.2024.8.13.0024, R$ 1.234.567,89, CPF 111.444.777-35.";
	const { content } = hidePersonalData(source);
	expect(content).toBe(
		"CPF {{oculto.1}}, {{oculto.2}}, CNPJ {{oculto.3}}, RG nº {{oculto.4}}. " +
			"Processo 0000001-23.2024.8.13.0024, R$ 1.234.567,89, CPF {{oculto.1}}.",
	);
	expect(restorePersonalData(`Novo: ${content}`, source)).toBe(
		`Novo: ${source}`,
	);
	expect(() =>
		normalizeContent(restorePersonalData("{{oculto.9}}", source)),
	).toThrow(/não existe/);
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
