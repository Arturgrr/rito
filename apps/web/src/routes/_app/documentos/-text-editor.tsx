import { Button } from "@rito/ui/components/button";
import { CheckboxLabel } from "@rito/ui/components/checkbox";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "@rito/ui/components/dropdown-menu";
import { Notice } from "@rito/ui/components/notice";
import { Textarea } from "@rito/ui/components/textarea";
import { Tooltip } from "@rito/ui/components/tooltip";
import { cn } from "@rito/ui/lib/utils";
import { useQuery } from "@tanstack/react-query";
import {
	BoldIcon,
	ChevronDownIcon,
	ItalicIcon,
	ListIcon,
	ListOrderedIcon,
	type LucideIcon,
	QuoteIcon,
	TextAlignCenterIcon,
} from "lucide-react";
import {
	type ReactNode,
	useDeferredValue,
	useMemo,
	useRef,
	useState,
} from "react";
import { errorMessage } from "@/lib/api.ts";
import {
	continueList,
	type Edit,
	insertField,
	type Selection,
	toggleLineStyle,
	toggleMark,
} from "./-formatting.ts";
import { parseMarkdown } from "./-markdown.ts";
import { DraftPaper } from "./-paper.tsx";
import { fieldsQuery } from "./-queries.ts";

type Format = (selection: Selection) => Edit | null;

const TOOLS: readonly {
	label: string;
	icon?: LucideIcon;
	format: Format;
}[] = [
	{ label: "Título", format: (at) => toggleLineStyle(at, "title") },
	{ label: "Subtítulo", format: (at) => toggleLineStyle(at, "subtitle") },
	{ label: "Negrito", icon: BoldIcon, format: (at) => toggleMark(at, "bold") },
	{
		label: "Itálico",
		icon: ItalicIcon,
		format: (at) => toggleMark(at, "italic"),
	},
	{
		label: "Lista",
		icon: ListIcon,
		format: (at) => toggleLineStyle(at, "list"),
	},
	{
		label: "Lista numerada",
		icon: ListOrderedIcon,
		format: (at) => toggleLineStyle(at, "numbered"),
	},
	{
		label: "Citação",
		icon: QuoteIcon,
		format: (at) => toggleLineStyle(at, "quote"),
	},
	{
		label: "Centralizar",
		icon: TextAlignCenterIcon,
		format: (at) => toggleLineStyle(at, "center"),
	},
];
const SHORTCUTS: Record<string, Format> = {
	b: (at) => toggleMark(at, "bold"),
	i: (at) => toggleMark(at, "italic"),
};

/** Texto à esquerda, prévia à direita. No celular, uma de cada vez. */
export function TextEditor({
	value,
	onChange,
	missingFields,
	filledPreview,
}: {
	value: string;
	onChange: (value: string) => void;
	missingFields?: ReadonlySet<string>;
	/** O mesmo texto com os dados de verdade no lugar dos campos. Só é montado quando a pessoa pede. */
	filledPreview?: ReactNode;
}) {
	const area = useRef<HTMLTextAreaElement>(null);
	const [showPreview, setShowPreview] = useState(false);
	const [filled, setFilled] = useState(false);
	const fields = useQuery(fieldsQuery);
	const labels = useMemo(
		() =>
			fields.data &&
			new Map<string, string>(
				fields.data.map(({ field, label }) => [field, label]),
			),
		[fields.data],
	);
	// A prévia pode chegar um instante depois; a digitação, não.
	const settled = useDeferredValue(value);
	const { blocks, problems } = useMemo(
		() => parseMarkdown(settled, labels ? new Set(labels.keys()) : null),
		[settled, labels],
	);

	function run(format: Format): boolean {
		const element = area.current;
		if (!element) return false;
		const { selectionStart, selectionEnd } = element;
		const edit = format({
			text: element.value,
			start: selectionStart,
			end: selectionEnd,
		});
		if (!edit) return false;
		applyEdit(element, edit, onChange);
		return true;
	}

	return (
		<div className="space-y-4">
			<div className="flex gap-1 lg:hidden">
				{[false, true].map((preview) => (
					<Button
						key={String(preview)}
						variant={showPreview === preview ? "secondary" : "ghost"}
						aria-pressed={showPreview === preview}
						onClick={() => setShowPreview(preview)}
					>
						{preview ? "Ver como fica" : "Escrever"}
					</Button>
				))}
			</div>
			<div className="grid gap-6 lg:grid-cols-2">
				<div
					className={cn(
						"flex min-w-0 flex-col gap-2 lg:h-[calc(100dvh-7.5rem)] lg:min-h-96",
						showPreview && "max-lg:hidden",
					)}
				>
					<div
						role="toolbar"
						aria-label="Formatar o texto"
						className="flex flex-wrap items-center gap-1"
					>
						{TOOLS.map(({ label, icon: Icon, format }) =>
							Icon ? (
								<Tooltip key={label} label={label}>
									<Button
										variant="ghost"
										size="icon"
										aria-label={label}
										onClick={() => run(format)}
									>
										<Icon aria-hidden />
									</Button>
								</Tooltip>
							) : (
								<Button
									key={label}
									variant="ghost"
									className="px-3"
									onClick={() => run(format)}
								>
									{label}
								</Button>
							),
						)}
						<DropdownMenu>
							<DropdownMenuTrigger
								render={
									<Button variant="outline" className="ml-auto">
										Inserir campo
										<ChevronDownIcon aria-hidden />
									</Button>
								}
							/>
							{/* O foco fica no texto, e não volta para o botão. */}
							<DropdownMenuContent finalFocus={area}>
								{fields.data?.map(({ field, label }) => (
									<DropdownMenuItem
										key={field}
										onClick={() => run((at) => insertField(at, field))}
									>
										{label}
									</DropdownMenuItem>
								))}
								{!fields.data && (
									<p className="text-muted-foreground px-3 py-2">
										{fields.isError
											? errorMessage(fields.error)
											: "Carregando…"}
									</p>
								)}
							</DropdownMenuContent>
						</DropdownMenu>
					</div>
					<Textarea
						ref={area}
						aria-label="Texto do documento"
						value={value}
						spellCheck
						className="field-sizing-fixed h-[65dvh] max-h-none resize-none p-4 leading-relaxed lg:h-auto lg:min-h-0 lg:flex-1"
						onChange={(event) => onChange(event.currentTarget.value)}
						onKeyDown={(event) => {
							const shortcut =
								(event.ctrlKey || event.metaKey) &&
								!event.altKey &&
								!event.shiftKey
									? SHORTCUTS[event.key.toLowerCase()]
									: undefined;
							const plainEnter =
								event.key === "Enter" &&
								!event.shiftKey &&
								!event.nativeEvent.isComposing;
							const format = shortcut ?? (plainEnter ? continueList : null);
							if (format && run(format)) event.preventDefault();
						}}
					/>
				</div>
				<section
					aria-label="Como fica"
					className={cn(
						"min-w-0 lg:h-[calc(100dvh-7.5rem)] lg:min-h-96 lg:overflow-y-auto",
						!showPreview && "max-lg:hidden",
					)}
				>
					{filledPreview && (
						<CheckboxLabel checked={filled} onCheckedChange={setFilled}>
							Mostrar com os dados preenchidos
						</CheckboxLabel>
					)}
					{filled ? (
						filledPreview
					) : (
						<DraftPaper
							blocks={blocks}
							fieldLabel={(field) => labels?.get(field) ?? field}
							missing={missingFields ?? NONE}
							empty="Conforme você escreve, o documento aparece aqui."
						/>
					)}
				</section>
			</div>
			{problems.length > 0 && (
				<Notice tone="danger" title="Corrija antes de salvar">
					<ul>
						{problems.map((problem) => (
							<li key={problem}>{problem}</li>
						))}
					</ul>
				</Notice>
			)}
		</div>
	);
}

const NONE: ReadonlySet<string> = new Set();

/**
 * `insertText` é o único jeito de mudar o campo sem apagar o histórico do "desfazer" (Ctrl+Z).
 * Marcado como obsoleto, mas sem substituto e aceito por todos os navegadores.
 */
function applyEdit(
	element: HTMLTextAreaElement,
	edit: Edit,
	onChange: (value: string) => void,
) {
	const { from, to, insert, selectStart, selectEnd } = edit;
	element.focus();
	element.setSelectionRange(from, to);
	const done =
		(insert === "" && from === to) ||
		document.execCommand(
			insert === "" ? "delete" : "insertText",
			false,
			insert,
		);
	if (!done) {
		element.setRangeText(insert, from, to);
		onChange(element.value);
	}
	element.setSelectionRange(selectStart, selectEnd);
}
