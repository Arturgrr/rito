import { Combobox } from "@rito/ui/components/combobox";
import { z } from "zod";
import { useClientNames, useClientOptions } from "@/lib/case-client.ts";
import { MonthNavigator, monthParam } from "./-sections.tsx";

/** Recebidos e despesas: um mês, ou tudo de um cliente para acertar as contas com ele. */
export const entriesSearch = z.object({
	mes: monthParam,
	cliente: z.uuid().optional().catch(undefined),
	pagina: z.coerce.number().int().min(2).optional().catch(undefined),
});

export function EntriesFilter({
	month,
	clientId,
	onChange,
}: {
	month: string;
	clientId: string | undefined;
	onChange: (search: z.output<typeof entriesSearch>) => void;
}) {
	const clients = useClientOptions();
	const names = useClientNames([clientId ?? null]);
	return (
		<div className="mb-5 flex flex-wrap items-center justify-between gap-3">
			{clientId ? (
				<h2 className="text-lg font-semibold">Todos os meses</h2>
			) : (
				<MonthNavigator
					month={month}
					onMonthChange={(mes) => onChange({ mes })}
				/>
			)}
			<div className="w-full sm:w-80">
				<Combobox
					{...clients}
					aria-label="Cliente"
					placeholder="Todos os clientes"
					value={
						clientId
							? { value: clientId, label: names.get(clientId) ?? "" }
							: null
					}
					onValueChange={(value) => onChange({ cliente: value?.value })}
				/>
			</div>
		</div>
	);
}
