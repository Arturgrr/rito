import { Badge } from "@rito/ui/components/badge";
import { Card, CardHeader, CardTitle } from "@rito/ui/components/card";
import { PageHeader } from "@rito/ui/components/page-header";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Fact, Facts } from "@/components/facts.tsx";
import { LimitedList } from "@/components/limited-list.tsx";
import { QueryView } from "@/components/query-view.tsx";
import { formatCivilDate, formatMoney } from "@/lib/format.ts";
import { BackToOrigin, useOrigin } from "../../-came-from.tsx";
import { describeTerms } from "../-labels.ts";
import {
	type Agreement,
	type AgreementInstallment,
	agreementQuery,
} from "../-queries.ts";
import { AgreementActions } from "./-agreement-actions.tsx";
import { InstallmentRow } from "./-installments.tsx";

export const Route = createFileRoute("/_app/financeiro/contratos/$id")({
	head: () => ({ meta: [{ title: "Contrato de honorários · Rito" }] }),
	component: AgreementPage,
});

function AgreementPage() {
	const { id } = Route.useParams();
	const origin = useOrigin({ to: "/financeiro/contratos", label: "Contratos" });
	const agreement = useQuery(agreementQuery(id));
	return (
		<>
			<BackToOrigin {...origin} />
			<QueryView query={agreement}>
				{(data) => <AgreementView agreement={data} />}
			</QueryView>
		</>
	);
}

const linkClass = "underline underline-offset-4 hover:no-underline";

function AgreementView({ agreement }: { agreement: Agreement }) {
	const { installments, clientName } = agreement;
	const isOpen = ({ status }: AgreementInstallment) =>
		status === "open" || status === "overdue";
	const open = installments.filter(isOpen);
	const settled = installments.filter((item) => !isOpen(item));
	const sum = (items: AgreementInstallment[], key: "paidCents" | "openCents") =>
		items.reduce((total, item) => total + item[key], 0);
	return (
		<>
			<PageHeader
				title={agreement.description}
				description={
					agreement.status === "closed" && (
						<>
							<Badge>
								Encerrado
								{agreement.endsOn && ` em ${formatCivilDate(agreement.endsOn)}`}
							</Badge>
							<span className="mt-1 block">
								Nenhuma cobrança nova é criada. O que ficou em aberto continua a
								receber.
							</span>
						</>
					)
				}
				actions={<AgreementActions agreement={agreement} />}
			/>
			<div className="space-y-6">
				<Card>
					<Facts>
						<Fact label="Cliente">
							<Link
								to="/clientes/$id"
								params={{ id: agreement.clientId }}
								className={linkClass}
							>
								{clientName ?? "Nome indisponível agora"}
							</Link>
						</Fact>
						{agreement.caseId && (
							<Fact label="Caso">
								<Link
									to="/casos/$id"
									params={{ id: agreement.caseId }}
									className={linkClass}
								>
									{agreement.caseTitle ?? "Nome indisponível agora"}
								</Link>
							</Fact>
						)}
						<Fact label="Combinado">{describeTerms(agreement)}</Fact>
						<Fact label="Recebido">
							{formatMoney(sum(installments, "paidCents"))}
						</Fact>
						<Fact label="A receber">{formatMoney(sum(open, "openCents"))}</Fact>
						{agreement.notes && (
							<Fact label="Observação" className="sm:col-span-2 lg:col-span-3">
								{agreement.notes}
							</Fact>
						)}
					</Facts>
				</Card>
				{installments.length === 0 && (
					<p className="text-muted-foreground">
						{agreement.status === "closed"
							? "Nenhuma cobrança foi feita neste contrato."
							: "Nenhuma cobrança ainda. Quando o cliente ganhar, use “Cobrar êxito”."}
					</p>
				)}
				<Installments title="A receber" items={open} clientName={clientName} />
				<Installments
					title="Pagas e canceladas"
					items={settled}
					clientName={clientName}
				/>
			</div>
		</>
	);
}

function Installments({
	title,
	items,
	clientName,
}: {
	title: string;
	items: AgreementInstallment[];
	clientName: string | null;
}) {
	if (items.length === 0) return null;
	return (
		<Card>
			<CardHeader>
				<CardTitle>{title}</CardTitle>
			</CardHeader>
			<LimitedList items={items}>
				{(item) => (
					<InstallmentRow
						key={item.id}
						installment={item}
						clientName={clientName}
					/>
				)}
			</LimitedList>
		</Card>
	);
}
