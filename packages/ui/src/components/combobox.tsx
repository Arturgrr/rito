import { Combobox as ComboboxPrimitive } from "@base-ui/react/combobox";
import { controlClass } from "@rito/ui/components/input";
import { itemClass, popupClass } from "@rito/ui/components/select";
import { cn } from "@rito/ui/lib/utils";
import { CheckIcon, ChevronDownIcon, XIcon } from "lucide-react";
import { useRef, useState } from "react";

export interface ComboboxOption {
	value: string;
	label: string;
	/** Segunda linha para diferenciar nomes iguais. */
	description?: string;
}

/**
 * Campo de busca com lista. O valor é a opção inteira, para o nome aparecer mesmo quando ela
 * não está na página de resultados atual.
 *
 * Com `onSearch`, quem filtra é a API: guarde o texto num estado, espere a pessoa parar de
 * digitar (`useDebouncedValue`) e passe o resultado em `options`.
 */
function Combobox({
	options,
	value,
	onValueChange,
	onSearch,
	loading = false,
	error,
	placeholder = "Digite para buscar",
	emptyMessage = "Nada encontrado.",
	disabled,
	className,
	"aria-label": ariaLabel,
}: {
	options: readonly ComboboxOption[];
	value: ComboboxOption | null;
	onValueChange: (value: ComboboxOption | null) => void;
	onSearch?: (text: string) => void;
	loading?: boolean;
	/** Falha na busca. Sem isto a lista vazia pareceria "não existe". */
	error?: string | undefined;
	placeholder?: string;
	emptyMessage?: string;
	disabled?: boolean;
	className?: string;
	"aria-label"?: string;
}) {
	const known =
		value && !options.some((option) => option.value === value.value);
	const items = known ? [...options, value] : [...options];
	const status = loading ? "Buscando…" : error;
	const [open, setOpen] = useState(false);
	const input = useRef<HTMLInputElement>(null);
	return (
		<ComboboxPrimitive.Root
			items={items}
			open={open}
			onOpenChange={setOpen}
			// O valor escolhido entra em `items` só para ter nome; na lista ele não aparece.
			filteredItems={onSearch ? [...options] : undefined}
			filter={onSearch ? null : undefined}
			value={value}
			disabled={disabled}
			onValueChange={onValueChange}
			itemToStringLabel={(option: ComboboxOption) => option.label}
			isItemEqualToValue={(option, selected) => option.value === selected.value}
			onInputValueChange={(text, { reason }) => {
				if (reason !== "item-press") onSearch?.(text.trim());
			}}
			locale="pt-BR"
		>
			<ComboboxPrimitive.InputGroup className="relative">
				<ComboboxPrimitive.Input
					ref={input}
					aria-label={ariaLabel}
					placeholder={placeholder}
					className={cn(controlClass, "h-11 pr-20 pl-3", className)}
				/>
				<div className="text-muted-foreground absolute inset-y-0 right-0 flex items-center">
					<ComboboxPrimitive.Clear
						aria-label="Limpar"
						className="hover:text-foreground focus-visible:ring-ring/50 grid h-full w-9 place-items-center outline-none focus-visible:ring-3"
					>
						<XIcon aria-hidden className="size-5" />
					</ComboboxPrimitive.Clear>
					<ComboboxPrimitive.Trigger
						aria-label="Abrir a lista"
						// Dentro de `Field`, o Base UI daria ao botão o mesmo nome do campo.
						aria-labelledby={undefined}
						tabIndex={0}
						onClick={(event) => {
							// O Base UI só atende o mouse. Teclado e leitor de tela chegam como clique sem contagem.
							if (event.detail > 0) return;
							setOpen(true);
							input.current?.focus();
						}}
						className="hover:text-foreground focus-visible:ring-ring/50 grid h-full w-10 place-items-center rounded-r-lg outline-none focus-visible:ring-3"
					>
						<ChevronDownIcon aria-hidden className="size-5" />
					</ComboboxPrimitive.Trigger>
				</div>
			</ComboboxPrimitive.InputGroup>
			<ComboboxPrimitive.Portal>
				<ComboboxPrimitive.Positioner
					className="z-50 outline-none"
					sideOffset={4}
				>
					<ComboboxPrimitive.Popup
						aria-busy={loading || undefined}
						className={cn(
							popupClass,
							"max-h-[min(var(--available-height),22rem)] w-(--anchor-width)",
						)}
					>
						<ComboboxPrimitive.Status
							className={cn(
								"px-3 py-2 empty:hidden",
								error && !loading
									? "text-destructive"
									: "text-muted-foreground",
							)}
						>
							{status}
						</ComboboxPrimitive.Status>
						<ComboboxPrimitive.Empty className="text-muted-foreground px-3 py-2 empty:hidden">
							{status ? null : emptyMessage}
						</ComboboxPrimitive.Empty>
						<ComboboxPrimitive.List>
							{(option: ComboboxOption) => (
								<ComboboxPrimitive.Item
									key={option.value}
									value={option}
									className={cn(itemClass, "justify-between")}
								>
									<span className="min-w-0">
										<span className="block">{option.label}</span>
										{option.description && (
											<span className="text-muted-foreground block text-sm">
												{option.description}
											</span>
										)}
									</span>
									<ComboboxPrimitive.ItemIndicator>
										<CheckIcon aria-hidden className="size-5" />
									</ComboboxPrimitive.ItemIndicator>
								</ComboboxPrimitive.Item>
							)}
						</ComboboxPrimitive.List>
					</ComboboxPrimitive.Popup>
				</ComboboxPrimitive.Positioner>
			</ComboboxPrimitive.Portal>
		</ComboboxPrimitive.Root>
	);
}

export { Combobox };
