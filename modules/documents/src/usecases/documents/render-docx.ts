import {
	AlignmentType,
	convertMillimetersToTwip,
	Document,
	Header,
	HeadingLevel,
	type IParagraphOptions,
	LineRuleType,
	Packer,
	PageNumber,
	Paragraph,
	TextRun,
} from "docx";
import {
	type Block,
	type Inline,
	parseContent,
	stripControl,
} from "./content.ts";
import { FIELD_LABELS, type FieldValues } from "./fields.ts";

const cm = (value: number) => convertMillimetersToTwip(value * 10);
const FONT = "Times New Roman";
/** Medidas em meios-pontos, como o Word usa. */
const BODY_SIZE = 24;
const QUOTE_SIZE = 20;
const ONE_AND_HALF = { line: 360, lineRule: LineRuleType.AUTO };
const SINGLE = { line: 240, lineRule: LineRuleType.AUTO };
const ALIGN = {
	left: AlignmentType.LEFT,
	center: AlignmentType.CENTER,
	right: AlignmentType.RIGHT,
	justify: AlignmentType.JUSTIFIED,
};
const HEADINGS = {
	1: HeadingLevel.HEADING_1,
	2: HeadingLevel.HEADING_2,
	3: HeadingLevel.HEADING_3,
};

/** A4, margens 3 cm (superior e esquerda) e 2 cm, texto justificado, entrelinha 1,5 (ABNT NBR 14724 e 10520). */
export async function renderDocx(input: {
	title: string;
	content: string;
	values: FieldValues;
	/** Peça não aprovada sai marcada no cabeçalho, para não ser protocolada por engano. */
	draft: boolean;
}): Promise<Buffer> {
	const paragraphs: Paragraph[] = [];
	let pageBreakBefore = false;
	for (const block of parseContent(input.content).blocks) {
		if (block.type === "page_break") {
			pageBreakBefore = true;
			continue;
		}
		paragraphs.push(...renderBlock(block, input.values, pageBreakBefore));
		pageBreakBefore = false;
	}
	const heading = {
		run: { font: FONT, size: BODY_SIZE, bold: true, color: "000000" },
		paragraph: { spacing: { ...ONE_AND_HALF, before: 240, after: 120 } },
	};
	const document = new Document({
		title: stripControl(input.title),
		creator: "Rito",
		styles: {
			default: {
				document: {
					run: {
						font: FONT,
						size: BODY_SIZE,
						language: { value: "pt-BR" },
					},
					paragraph: { spacing: ONE_AND_HALF },
				},
				heading1: heading,
				heading2: heading,
				heading3: heading,
			},
		},
		sections: [
			{
				properties: {
					page: {
						size: { width: cm(21), height: cm(29.7) },
						margin: {
							top: cm(3),
							left: cm(3),
							bottom: cm(2),
							right: cm(2),
							header: cm(1.25),
							footer: cm(1),
						},
					},
				},
				headers: { default: pageHeader(input.draft) },
				children: paragraphs,
			},
		],
	});
	return Packer.toBuffer(document);
}

function pageHeader(draft: boolean): Header {
	return new Header({
		children: [
			new Paragraph({
				alignment: AlignmentType.RIGHT,
				spacing: SINGLE,
				children: [
					...(draft
						? [
								new TextRun({
									text: "RASCUNHO, NÃO APROVADO    ",
									bold: true,
									size: QUOTE_SIZE,
									color: "B00020",
								}),
							]
						: []),
					new TextRun({ children: [PageNumber.CURRENT], size: QUOTE_SIZE }),
				],
			}),
		],
	});
}

function renderBlock(
	block: Exclude<Block, { type: "page_break" }>,
	values: FieldValues,
	pageBreakBefore: boolean,
): Paragraph[] {
	const paragraph = (
		inlines: Inline[],
		options: IParagraphOptions,
		size?: number,
	) =>
		new Paragraph({
			...options,
			...(pageBreakBefore ? { pageBreakBefore } : {}),
			children: runs(inlines, values, size),
		});
	switch (block.type) {
		case "heading":
			return [
				paragraph(block.inlines, {
					heading: HEADINGS[block.level],
					keepNext: true,
				}),
			];
		case "paragraph":
			return [
				paragraph(block.inlines, {
					alignment: ALIGN[block.align],
					spacing: { ...ONE_AND_HALF, after: 120 },
					...(block.align === "justify"
						? { indent: { firstLine: cm(1.25) } }
						: {}),
				}),
			];
		case "quote":
			return [
				paragraph(
					block.inlines,
					{
						alignment: AlignmentType.JUSTIFIED,
						indent: { left: cm(4) },
						spacing: { ...SINGLE, before: 120, after: 240 },
					},
					QUOTE_SIZE,
				),
			];
		case "list":
			return block.items.map(
				(item, index) =>
					new Paragraph({
						...(pageBreakBefore && index === 0 ? { pageBreakBefore } : {}),
						alignment: AlignmentType.JUSTIFIED,
						indent: { left: cm(1.25), hanging: cm(0.75) },
						spacing: { ...ONE_AND_HALF, after: 80 },
						children: [
							new TextRun({ children: [item.marker, "\t"] }),
							...runs(item.inlines, values),
						],
					}),
			);
	}
}

function runs(inlines: Inline[], values: FieldValues, size?: number) {
	return inlines.flatMap((part) => {
		const value = "text" in part ? part.text : values[part.field];
		const missing = value === undefined;
		const text =
			value ??
			("field" in part ? `[PREENCHER: ${FIELD_LABELS[part.field]}]` : "");
		return stripControl(text)
			.split("\n")
			.map(
				(line, index) =>
					new TextRun({
						text: line,
						// Só quando verdadeiro: `false` explícito desligaria o negrito do estilo de título.
						...(part.bold ? { bold: true } : {}),
						...(part.italic ? { italics: true } : {}),
						...(part.underline ? { underline: {} } : {}),
						...(missing ? { highlight: "yellow" as const } : {}),
						...(size ? { size } : {}),
						...(index > 0 ? { break: 1 } : {}),
					}),
			);
	});
}
