import { Badge } from "@rito/ui/components/badge";
import { Button } from "@rito/ui/components/button";
import { Card, CardHeader, CardTitle } from "@rito/ui/components/card";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { PlusIcon } from "lucide-react";
import { QueryView } from "@/components/query-view.tsx";
import { todayInOffice } from "@/lib/format.ts";
import { NewAppointment } from "../../agenda/-components/new-appointment.tsx";
import { KIND } from "../../agenda/-labels.ts";
import { describeWhen } from "../../agenda/-time.ts";
import { type CaseDetail, caseAppointmentsQuery } from "../-queries.ts";

export function CaseAppointments({ data }: { data: CaseDetail }) {
	const appointments = useQuery(
		caseAppointmentsQuery(data.id, todayInOffice()),
	);
	return (
		<Card>
			<CardHeader>
				<CardTitle className="min-w-0">Próximos compromissos</CardTitle>
				<NewAppointment
					linkedCase={{ value: data.id, label: data.title }}
					trigger={
						<Button variant="outline" size="sm">
							<PlusIcon aria-hidden />
							Agendar
						</Button>
					}
				/>
			</CardHeader>
			<QueryView query={appointments}>
				{(items) =>
					items.length === 0 ? (
						<p className="text-muted-foreground">
							Nenhum compromisso marcado daqui para a frente.
						</p>
					) : (
						<ul className="divide-y">
							{items.map((item) => (
								<li key={item.id} className="py-3 first:pt-0 last:pb-0">
									<div className="flex flex-wrap items-center gap-x-3 gap-y-1">
										<Link
											to="/agenda"
											search={{ id: item.id }}
											className="text-primary font-medium underline underline-offset-4 hover:no-underline"
										>
											{item.title}
										</Link>
										{item.status === "proposed" && (
											<Badge tone="warning">Falta confirmar</Badge>
										)}
										{item.status === "done" && (
											<Badge tone="success">Realizado</Badge>
										)}
									</div>
									<p>{describeWhen(item)}</p>
									<p className="text-muted-foreground wrap-anywhere">
										{KIND[item.kind]}
										{item.location && `, ${item.location}`}
									</p>
								</li>
							))}
						</ul>
					)
				}
			</QueryView>
		</Card>
	);
}
