import { cn } from "@rito/ui/lib/utils";
import { Fragment, type ReactNode, useMemo } from "react";
import type { Block, Inline } from "./-markdown.ts";

const paperClass =
	"bg-card rounded-xl border p-5 font-serif lining-nums leading-relaxed wrap-anywhere sm:p-8 [&>*+*]:mt-4";

const classes = {
	h1: "text-xl font-bold",
	h2: "text-lg font-bold",
	h3: "font-bold",
	quote: "ml-6 border-l-2 pl-4 text-[0.95em] sm:ml-16",
	list: "space-y-2",
	item: "flex gap-2 pl-2",
	marker: "min-w-6 shrink-0",
	pageBreak: "border-t-2 border-dashed",
	missing:
		"bg-warning-soft text-warning inline-block rounded px-1 font-sans text-[0.9em] font-medium",
	field:
		"bg-info-soft text-info inline-block rounded px-1 font-sans text-[0.9em]",
};
const ALIGN: Record<string, string> = {
	left: "text-left",
	center: "text-center",
	right: "text-right",
	// Justificado abre buracos em tela estreita; no Word ele sai justificado.
	justify: "text-left",
};

/** Prévia do que está sendo digitado. Os campos aparecem pelo nome; o valor só a API sabe. */
export function DraftPaper({
	blocks,
	fieldLabel,
	missing,
	empty,
}: {
	blocks: readonly Block[];
	fieldLabel: (field: string) => string;
	/** Campos que a API já disse que não consegue preencher. */
	missing: ReadonlySet<string>;
	empty: string;
}) {
	const inlines = (parts: readonly Inline[]) =>
		parts.map((part, index) => (
			<Fragment key={index}>{renderInline(part, fieldLabel, missing)}</Fragment>
		));
	return (
		<div className={paperClass}>
			{blocks.length === 0 && (
				<p className="text-muted-foreground font-sans">{empty}</p>
			)}
			{blocks.map((block, index) => (
				<Fragment key={index}>{renderBlock(block, inlines)}</Fragment>
			))}
		</div>
	);
}

function renderBlock(
	block: Block,
	inlines: (parts: readonly Inline[]) => ReactNode,
): ReactNode {
	switch (block.type) {
		case "heading": {
			const Tag = `h${block.level}` as const;
			return <Tag className={classes[Tag]}>{inlines(block.inlines)}</Tag>;
		}
		case "paragraph":
			return <p className={ALIGN[block.align]}>{inlines(block.inlines)}</p>;
		case "quote":
			return (
				<blockquote className={classes.quote}>
					{inlines(block.inlines)}
				</blockquote>
			);
		case "list":
			return (
				<ul className={classes.list}>
					{block.items.map((item, index) => (
						<li key={index} className={classes.item}>
							<span className={classes.marker}>{item.marker}</span>
							<span className="min-w-0">{inlines(item.inlines)}</span>
						</li>
					))}
				</ul>
			);
		case "page_break":
			return <hr className={classes.pageBreak} />;
	}
}

function renderInline(
	part: Inline,
	fieldLabel: (field: string) => string,
	missing: ReadonlySet<string>,
): ReactNode {
	let node: ReactNode =
		"text" in part ? (
			<span className="whitespace-pre-line">{part.text}</span>
		) : (
			<span
				className={missing.has(part.field) ? classes.missing : classes.field}
			>
				{fieldLabel(part.field)}
			</span>
		);
	if (part.underline) node = <u>{node}</u>;
	if (part.italic) node = <em>{node}</em>;
	if (part.bold) node = <strong>{node}</strong>;
	return node;
}

/**
 * Documento preenchido pela API. O HTML dela já vem escapado, mas nada é injetado: ele é lido em um
 * documento inerte e só as marcas conhecidas viram elementos; de qualquer outra sobra o texto.
 */
export function FilledPaper({ html }: { html: string }) {
	const content = useMemo(
		() => readNodes(new DOMParser().parseFromString(html, "text/html").body),
		[html],
	);
	return (
		<div className={paperClass}>
			{html === "" ? (
				<p className="text-muted-foreground font-sans">
					O documento ainda não tem texto.
				</p>
			) : (
				content
			)}
		</div>
	);
}

function readNodes(parent: Node): ReactNode[] {
	return [...parent.childNodes].flatMap((node, index): ReactNode[] => {
		if (node.nodeType === Node.TEXT_NODE) {
			// A API separa os blocos com quebras de linha.
			return node.textContent === "\n" ? [] : [node.textContent];
		}
		if (!(node instanceof Element)) return [];
		return [
			<Fragment key={index}>{readElement(node, readNodes(node))}</Fragment>,
		];
	});
}

function readElement(element: Element, children: ReactNode[]): ReactNode {
	switch (element.tagName) {
		case "H1":
			return <h1 className={classes.h1}>{children}</h1>;
		case "H2":
			return <h2 className={classes.h2}>{children}</h2>;
		case "H3":
			return <h3 className={classes.h3}>{children}</h3>;
		case "P": {
			const align = /^align-(\w+)$/.exec(element.className)?.[1] ?? "";
			return <p className={cn(ALIGN[align])}>{children}</p>;
		}
		case "BLOCKQUOTE":
			return <blockquote className={classes.quote}>{children}</blockquote>;
		case "UL":
			return <ul className={classes.list}>{children}</ul>;
		case "LI":
			return (
				<li className={classes.item}>
					{children[0]}
					<span className="min-w-0">{children.slice(1)}</span>
				</li>
			);
		case "SPAN":
			return <span className={classes.marker}>{children}</span>;
		case "HR":
			return <hr className={classes.pageBreak} />;
		case "BR":
			return <br />;
		case "MARK":
			return <mark className={classes.missing}>{children}</mark>;
		case "STRONG":
			return <strong>{children}</strong>;
		case "EM":
			return <em>{children}</em>;
		case "U":
			return <u>{children}</u>;
		default:
			return children;
	}
}
