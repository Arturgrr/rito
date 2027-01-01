import { Button } from "@rito/ui/components/button";
import { Combobox, type ComboboxOption } from "@rito/ui/components/combobox";
import { Field } from "@rito/ui/components/field";
import { XIcon } from "lucide-react";
import { useState } from "react";
import { useClientOptions } from "@/lib/case-client.ts";

/** Um ou mais clientes já cadastrados. */
export function ClientsField({
	value,
	onChange,
	error,
}: {
	value: readonly ComboboxOption[];
	onChange: (value: ComboboxOption[]) => void;
	error?: string | undefined;
}) {
	const search = useClientOptions();
	// Troca a cada escolha: o campo volta vazio, pronto para o próximo cliente.
	const [picks, setPicks] = useState(0);
	return (
		<div className="space-y-3">
			{value.length > 0 && (
				<ul aria-label="Clientes escolhidos" className="space-y-2">
					{value.map((client) => (
						<li
							key={client.value}
							className="bg-muted flex items-center justify-between gap-3 rounded-lg py-1 pr-1 pl-3"
						>
							<span className="min-w-0 wrap-anywhere">{client.label}</span>
							<Button
								variant="ghost"
								size="icon-sm"
								aria-label={`Tirar ${client.label} do caso`}
								onClick={() =>
									onChange(value.filter((item) => item.value !== client.value))
								}
							>
								<XIcon aria-hidden />
							</Button>
						</li>
					))}
				</ul>
			)}
			<Field
				label={value.length > 0 ? "Incluir outro cliente" : "Cliente"}
				optional={value.length > 0}
				error={error}
			>
				<Combobox
					key={picks}
					{...search}
					options={search.options.filter(
						(option) => !value.some((item) => item.value === option.value),
					)}
					placeholder="Digite o nome ou o CPF"
					emptyMessage="Nenhum cliente encontrado."
					value={null}
					onValueChange={(next) => {
						if (!next) return;
						onChange([...value, next]);
						search.onSearch("");
						setPicks(picks + 1);
					}}
				/>
			</Field>
		</div>
	);
}
