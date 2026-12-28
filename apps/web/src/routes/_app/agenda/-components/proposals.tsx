import { Button } from "@rito/ui/components/button";
import { Notice } from "@rito/ui/components/notice";
import { useQuery } from "@tanstack/react-query";
import { todayInOffice } from "@/lib/format.ts";
import { proposalsQuery } from "../-queries.ts";
import { describeWhen } from "../-time.ts";
import { AppointmentLink } from "./appointment-link.tsx";

/** O que a IA propôs, em qualquer data. A decisão é dentro do compromisso, com tudo à vista. */
export function Proposals() {
	const proposals = useQuery(proposalsQuery(todayInOffice()));
	if (proposals.isError) {
		return (
			<Notice
				tone="warning"
				title="Não foi possível conferir se há proposta por confirmar"
				className="mb-6"
			>
				<Button
					variant="outline"
					size="sm"
					pending={proposals.isFetching}
					onClick={() => void proposals.refetch()}
				>
					Tentar de novo
				</Button>
			</Notice>
		);
	}
	if (!proposals.data || proposals.data.length === 0) return null;
	return (
		<Notice
			tone="warning"
			title={
				proposals.data.length === 1
					? "A IA propôs 1 compromisso. Confirme ou descarte."
					: `A IA propôs ${proposals.data.length} compromissos. Confirme ou descarte cada um.`
			}
			className="mb-6"
		>
			<ul className="space-y-2">
				{proposals.data.map((item) => (
					<li key={item.id}>
						<AppointmentLink
							id={item.id}
							className="text-primary font-medium underline underline-offset-4 hover:no-underline"
						>
							{item.title}
						</AppointmentLink>
						<span className="block">{describeWhen(item)}</span>
					</li>
				))}
			</ul>
		</Notice>
	);
}
