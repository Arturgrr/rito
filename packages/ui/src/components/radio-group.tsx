import { Radio } from "@base-ui/react/radio";
import { RadioGroup as RadioGroupPrimitive } from "@base-ui/react/radio-group";
import { cn } from "@rito/ui/lib/utils";
import type * as React from "react";
import { useId } from "react";

/** Poucas opções que a pessoa precisa ver todas antes de escolher. Dentro de `Field`, ou com `aria-label`. */
function RadioGroup<Value extends string>({
	options,
	value,
	onValueChange,
	className,
	"aria-label": ariaLabel,
}: {
	options: readonly {
		value: Value;
		label: React.ReactNode;
		description?: React.ReactNode;
	}[];
	value: Value;
	onValueChange: (value: Value) => void;
	className?: string;
	"aria-label"?: string;
}) {
	const id = useId();
	return (
		<RadioGroupPrimitive
			aria-label={ariaLabel}
			value={value}
			onValueChange={(next: Value) => onValueChange(next)}
			className={cn("flex flex-col", className)}
		>
			{options.map((option) => (
				<label
					key={option.value}
					className="flex min-h-11 cursor-pointer items-start gap-3 py-2 leading-normal"
				>
					<Radio.Root
						value={option.value}
						// Dentro de `Field`, o Base UI daria a toda opção o nome do campo.
						aria-labelledby={`${id}-${option.value}`}
						className="border-input bg-card focus-visible:ring-ring/50 data-checked:border-primary mt-0.5 grid size-6 shrink-0 cursor-pointer place-items-center rounded-full border outline-none focus-visible:ring-3 data-disabled:opacity-60"
					>
						<Radio.Indicator className="bg-primary size-3 rounded-full" />
					</Radio.Root>
					<span>
						<span id={`${id}-${option.value}`}>{option.label}</span>
						{option.description && (
							<span className="text-muted-foreground block text-sm">
								{option.description}
							</span>
						)}
					</span>
				</label>
			))}
		</RadioGroupPrimitive>
	);
}

export { RadioGroup };
