import { buttonVariants } from "@rito/ui/components/button";
import { Card, CardHeader, CardTitle } from "@rito/ui/components/card";
import { cn } from "@rito/ui/lib/utils";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { PlusIcon } from "lucide-react";
import { Fact, Facts } from "@/components/facts.tsx";
import { QueryView } from "@/components/query-view.tsx";
import { formatMoney } from "@/lib/format.ts";
import { caseFeesQuery } from "../-queries.ts";

export function CaseFees({ caseId }: { caseId: string }) {
	const fees = useQuery(caseFeesQuery(caseId));
	const only = fees.data?.length === 1 ? fees.data[0] : undefined;
	const linkClass = cn(buttonVariants({ variant: "outline" }));
	return (
		<Card>
			<CardHeader>
				<CardTitle>Honorários</CardTitle>
				<div className="flex flex-wrap gap-3">
					{only && (
						<Link
							to="/financeiro/contratos/$id"
							params={{ id: only.id }}
							className={linkClass}
						>
							Ver contrato
						</Link>
					)}
					{fees.data && fees.data.length > 1 && (
						<Link to="/financeiro/contratos" className={linkClass}>
							Ver contratos
						</Link>
					)}
					<Link
						to="/financeiro/contratos/novo"
						search={{ caso: caseId }}
						className={linkClass}
					>
						<PlusIcon aria-hidden />
						Novo contrato
					</Link>
				</div>
			</CardHeader>
			<QueryView query={fees}>
				{(items) => {
					if (items.length === 0) {
						return (
							<p className="text-muted-foreground">
								Nenhum contrato de honorários para este caso.
							</p>
						);
					}
					const sum = (key: "paidCents" | "openCents" | "overdueCents") =>
						items.reduce((total, item) => total + item[key], 0);
					return (
						<Facts>
							<Fact label="Já recebido">{formatMoney(sum("paidCents"))}</Fact>
							<Fact label="A receber">{formatMoney(sum("openCents"))}</Fact>
							<Fact label="Atrasado">
								<span
									className={
										sum("overdueCents") > 0
											? "text-destructive font-medium"
											: undefined
									}
								>
									{formatMoney(sum("overdueCents"))}
								</span>
							</Fact>
						</Facts>
					);
				}}
			</QueryView>
		</Card>
	);
}
