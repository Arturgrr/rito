import { Radio } from "@base-ui/react/radio";
import { RadioGroup } from "@base-ui/react/radio-group";
import { cn } from "@rito/ui/lib/utils";

/** Troca o jeito de ver a mesma lista: duas a quatro opções curtas, lado a lado. */
function Segmented<Value extends string>({
	options,
	value,
	onValueChange,
	className,
	"aria-label": ariaLabel,
}: {
	options: readonly { value: Value; label: string }[];
	value: Value;
	onValueChange: (value: Value) => void;
	className?: string;
	"aria-label": string;
}) {
	return (
		<RadioGroup
			aria-label={ariaLabel}
			value={value}
			onValueChange={(next: Value) => onValueChange(next)}
			className={cn(
				"border-input bg-card inline-flex h-11 w-fit gap-1 rounded-lg border p-1",
				className,
			)}
		>
			{options.map((option) => (
				<Radio.Root
					key={option.value}
					value={option.value}
					className="text-muted-foreground data-unchecked:hover:text-foreground focus-visible:ring-ring/50 data-checked:bg-primary data-checked:text-primary-foreground flex flex-1 cursor-pointer items-center justify-center rounded-md px-3 font-medium whitespace-nowrap outline-none select-none focus-visible:ring-3"
				>
					{option.label}
				</Radio.Root>
			))}
		</RadioGroup>
	);
}

export { Segmented };
