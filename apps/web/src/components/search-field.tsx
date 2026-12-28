import { Input } from "@rito/ui/components/input";
import { SearchIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useDebouncedValue } from "@/lib/use-debounced-value.ts";

/** Busca de uma lista: avisa quando a pessoa para de digitar. O valor de verdade fica na URL. */
export function SearchField({
	label,
	placeholder,
	value,
	onSearch,
}: {
	/** Para leitor de tela. */
	label: string;
	placeholder: string;
	value: string;
	onSearch: (text: string) => void;
}) {
	const [text, setText] = useState(value);
	const settled = useDebouncedValue(text);
	const sent = useRef(value);

	// biome-ignore lint/correctness/useExhaustiveDependencies: só quando o texto assenta
	useEffect(() => {
		if (settled.trim() === sent.current) return;
		sent.current = settled.trim();
		onSearch(sent.current);
	}, [settled]);

	// Voltar no navegador ou limpar os filtros muda a URL por fora.
	useEffect(() => {
		if (value === sent.current) return;
		sent.current = value;
		setText(value);
	}, [value]);

	return (
		<div className="relative min-w-0 flex-1 basis-64">
			<SearchIcon
				aria-hidden
				className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-5 -translate-y-1/2"
			/>
			<Input
				type="search"
				aria-label={label}
				placeholder={placeholder}
				autoComplete="off"
				className="pl-10"
				value={text}
				onChange={(event) => setText(event.currentTarget.value)}
			/>
		</div>
	);
}
