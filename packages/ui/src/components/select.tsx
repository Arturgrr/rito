import { Select as SelectPrimitive } from "@base-ui/react/select";
import { controlClass } from "@rito/ui/components/input";
import { cn } from "@rito/ui/lib/utils";
import { CheckIcon, ChevronDownIcon } from "lucide-react";

export interface SelectOption<Value extends string> {
	value: Value;
	label: string;
}

export const popupClass =
	"z-50 origin-(--transform-origin) overflow-y-auto overscroll-contain rounded-lg border bg-popover p-1 text-popover-foreground shadow-md outline-none duration-100 data-closed:animate-out data-open:animate-in data-closed:fade-out-0 data-open:fade-in-0";

export const itemClass =
	"flex min-h-11 cursor-pointer select-none items-center gap-2 rounded-md px-3 py-2 outline-none data-disabled:pointer-events-none data-highlighted:bg-accent data-highlighted:text-accent-foreground data-disabled:opacity-60";

/** Lista curta e fixa. Para escolher entre muitos (cliente, caso), use `Combobox`. */
function Select<Value extends string>({
	options,
	value,
	onValueChange,
	placeholder = "Escolha",
	disabled,
	className,
	"aria-label": ariaLabel,
}: {
	options: readonly SelectOption<Value>[];
	value: Value | null;
	onValueChange: (value: Value) => void;
	placeholder?: string;
	disabled?: boolean;
	className?: string;
	/** Só quando não estiver dentro de `Field`. */
	"aria-label"?: string;
}) {
	return (
		<SelectPrimitive.Root
			items={options}
			value={value}
			disabled={disabled}
			onValueChange={(next) => {
				if (next !== null) onValueChange(next);
			}}
		>
			<SelectPrimitive.Trigger
				aria-label={ariaLabel}
				data-slot="select"
				className={cn(
					controlClass,
					"flex h-11 items-center justify-between gap-2 px-3 text-left",
					className,
				)}
			>
				<SelectPrimitive.Value
					placeholder={placeholder}
					className="data-placeholder:text-muted-foreground truncate"
				/>
				<SelectPrimitive.Icon className="text-muted-foreground shrink-0">
					<ChevronDownIcon className="size-5" />
				</SelectPrimitive.Icon>
			</SelectPrimitive.Trigger>
			<SelectPrimitive.Portal>
				<SelectPrimitive.Positioner
					className="z-50 outline-none"
					sideOffset={4}
					alignItemWithTrigger={false}
				>
					<SelectPrimitive.Popup
						className={cn(
							popupClass,
							"max-h-[min(var(--available-height),24rem)] min-w-(--anchor-width)",
						)}
					>
						<SelectPrimitive.List>
							{options.map((option) => (
								<SelectPrimitive.Item
									key={option.value}
									value={option.value}
									className={cn(itemClass, "justify-between")}
								>
									<SelectPrimitive.ItemText>
										{option.label}
									</SelectPrimitive.ItemText>
									<SelectPrimitive.ItemIndicator>
										<CheckIcon aria-hidden className="size-5" />
									</SelectPrimitive.ItemIndicator>
								</SelectPrimitive.Item>
							))}
						</SelectPrimitive.List>
					</SelectPrimitive.Popup>
				</SelectPrimitive.Positioner>
			</SelectPrimitive.Portal>
		</SelectPrimitive.Root>
	);
}

export { Select };
