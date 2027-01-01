import { Badge } from "@rito/ui/components/badge";
import { buttonVariants } from "@rito/ui/components/button";
import { Card, CardHeader, CardTitle } from "@rito/ui/components/card";
import { cn } from "@rito/ui/lib/utils";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { PlusIcon } from "lucide-react";
import { QueryView } from "@/components/query-view.tsx";
import { todayInOffice } from "@/lib/format.ts";
import { describeDue, formatDayWithWeekday } from "@/lib/relative-date.ts";
import { type CaseDetail, caseDeadlinesQuery } from "../-queries.ts";

/** Só leitura: confirmar, cumprir e alterar prazo é na tela de Prazos, com a conta à vista. */
export function CaseDeadlines({ data }: { data: CaseDetail }) {
	const deadlines = useQuery(caseDeadlinesQuery(data.id));
	const today = todayInOffice();
	const courts = new Set(data.proceedings.map(({ courtCode }) => courtCode));
	const [court] = courts;
	return (
		<Card>
			<CardHeader>
				<CardTitle>Prazos</CardTitle>
				<Link
					to="/prazos/novo"
					// Com processos em tribunais diferentes, quem escolhe o tribunal é a pessoa.
					search={{
						caso: data.id,
						...(court && courts.size === 1 && { tribunal: court }),
					}}
					className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
				>
					<PlusIcon aria-hidden />
					Novo prazo
				</Link>
			</CardHeader>
			<QueryView query={deadlines}>
				{(items) =>
					items.length === 0 ? (
						<p className="text-muted-foreground">
							Nenhum prazo por resolver neste caso.
						</p>
					) : (
						<ul className="divide-y">
							{items.map((deadline) => (
								<li key={deadline.id} className="py-3 first:pt-0 last:pb-0">
									<div className="flex flex-wrap items-center gap-x-3 gap-y-1">
										<Link
											to="/prazos"
											search={{ id: deadline.id }}
											className="text-primary font-medium underline underline-offset-4 hover:no-underline"
										>
											{deadline.title}
										</Link>
										{deadline.status === "proposed" && (
											<Badge tone="warning">Falta confirmar</Badge>
										)}
									</div>
									<p
										className={cn(
											deadline.overdue && "text-destructive font-medium",
										)}
									>
										{formatDayWithWeekday(deadline.dueOn)},{" "}
										{describeDue(deadline.dueOn, today)}
									</p>
									{deadline.warnings.length > 0 && (
										<p className="text-warning">
											{deadline.warnings.length === 1
												? "Há 1 aviso sobre a contagem. Abra o prazo para ler."
												: `Há ${deadline.warnings.length} avisos sobre a contagem. Abra o prazo para ler.`}
										</p>
									)}
								</li>
							))}
						</ul>
					)
				}
			</QueryView>
		</Card>
	);
}
