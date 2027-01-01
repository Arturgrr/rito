import { buttonVariants } from "@rito/ui/components/button";
import { Card, CardHeader, CardTitle } from "@rito/ui/components/card";
import { Pagination } from "@rito/ui/components/pagination";
import { cn } from "@rito/ui/lib/utils";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { PlusIcon } from "lucide-react";
import { useState } from "react";
import { QueryView } from "@/components/query-view.tsx";
import { CaseStatusBadge } from "../../casos/-components/case-badges.tsx";
import { AREA } from "../../casos/-labels.ts";
import { casesQuery } from "../../casos/-queries.ts";

export function ClientCases({
	clientId,
	canOpenCase,
}: {
	clientId: string;
	canOpenCase: boolean;
}) {
	const [page, setPage] = useState(1);
	const cases = useQuery(casesQuery({ clientId, page }));
	return (
		<Card>
			<CardHeader>
				<CardTitle>Casos</CardTitle>
				{canOpenCase && (
					<Link
						to="/casos/novo"
						search={{ cliente: clientId }}
						className={cn(buttonVariants({ variant: "outline" }))}
					>
						<PlusIcon aria-hidden />
						Novo caso
					</Link>
				)}
			</CardHeader>
			<QueryView query={cases} onPageChange={setPage}>
				{({ items, pageSize, total }) =>
					items.length === 0 ? (
						<p className="text-muted-foreground">
							Nenhum caso com este cliente.
						</p>
					) : (
						<div>
							<ul className="divide-y">
								{items.map((item) => (
									<li
										key={item.id}
										className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3 first:pt-0 last:pb-0"
									>
										<div className="min-w-0">
											<Link
												to="/casos/$id"
												params={{ id: item.id }}
												search={{ cliente: clientId }}
												className="text-primary font-medium underline underline-offset-4 hover:no-underline"
											>
												{item.title}
											</Link>
											<p className="text-muted-foreground">{AREA[item.area]}</p>
										</div>
										<CaseStatusBadge status={item.status} />
									</li>
								))}
							</ul>
							<Pagination
								page={page}
								pageSize={pageSize}
								total={total}
								onPageChange={setPage}
							/>
						</div>
					)
				}
			</QueryView>
		</Card>
	);
}
