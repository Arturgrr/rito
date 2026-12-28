import { DateField } from "@rito/ui/components/date-field";
import { Field } from "@rito/ui/components/field";
import { isCivilDate } from "@rito/ui/lib/civil-date";
import { useState } from "react";

/** Data que filtra uma lista. O valor de verdade fica na URL e só muda com a data inteira, ou vazia. */
export function DateFilter({
	label,
	value,
	min,
	className,
	onChange,
}: {
	label: string;
	value: string | undefined;
	min?: string | undefined;
	className?: string;
	onChange: (value: string | undefined) => void;
}) {
	const [draft, setDraft] = useState(value ?? "");
	const [applied, setApplied] = useState(value);
	// A URL mudou por fora (voltar, limpar): o campo acompanha.
	if (applied !== value) {
		setApplied(value);
		setDraft(value ?? "");
	}
	const incomplete = draft !== "" && !isCivilDate(draft);
	return (
		<Field label={label} {...(className && { className })}>
			<DateField
				value={draft}
				{...(min && { min })}
				onValueChange={(next) => {
					setDraft(next);
					const settled = isCivilDate(next) ? next : undefined;
					if (settled === value || (next !== "" && !settled)) return;
					setApplied(settled);
					onChange(settled);
				}}
			/>
			{incomplete && (
				<span className="text-muted-foreground text-sm">
					Data incompleta, ainda sem efeito.
				</span>
			)}
		</Field>
	);
}
