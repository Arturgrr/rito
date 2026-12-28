import { Notice } from "@rito/ui/components/notice";
import { useQuery } from "@tanstack/react-query";
import type { whenBody } from "../-appointment-values.ts";
import { KIND } from "../-labels.ts";
import { appointmentsQuery } from "../-queries.ts";
import { describeWhen, officeInstant, overlaps } from "../-time.ts";

type When = NonNullable<ReturnType<typeof whenBody>>;

/** Avisa antes de salvar que o horário já está ocupado. É aviso: a pauta do fórum não espera a agenda. */
export function ConflictNotice({
	when,
	from,
	to,
	exceptId,
}: {
	when: When;
	from: string;
	to: string;
	exceptId?: string | undefined;
}) {
	const near = useQuery(appointmentsQuery({ from, to }));
	if (near.isPending || near.isPlaceholderData) return null;
	if (near.isError) {
		return (
			<Notice tone="warning">
				Não foi possível conferir se já há outro compromisso neste horário.
			</Notice>
		);
	}
	const period = when.allDay
		? {
				startsAt: officeInstant(from, "00:00"),
				// O último minuto do dia basta para comparar com o que começa antes dele.
				endsAt: officeInstant(to, "23:59"),
			}
		: when;
	const taken = near.data.filter(
		(item) =>
			item.id !== exceptId &&
			(item.status === "scheduled" || item.status === "proposed") &&
			overlaps(period, item),
	);
	if (taken.length === 0) return null;
	return (
		<Notice tone="warning" title="Já há compromisso neste horário">
			<ul className="space-y-1">
				{taken.map((item) => (
					<li key={item.id}>
						{KIND[item.kind]}: {item.title}, {describeWhen(item)}
						{item.status === "proposed" && " (falta confirmar)"}
					</li>
				))}
			</ul>
		</Notice>
	);
}
