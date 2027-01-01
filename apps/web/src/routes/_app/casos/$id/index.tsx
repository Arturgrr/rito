import { Badge } from "@rito/ui/components/badge";
import { Button, buttonVariants } from "@rito/ui/components/button";
import { ConfirmAction } from "@rito/ui/components/confirm-action";
import { Notice } from "@rito/ui/components/notice";
import { PageHeader } from "@rito/ui/components/page-header";
import { Tabs, TabsList, TabsPanel, TabsTab } from "@rito/ui/components/tabs";
import { cn } from "@rito/ui/lib/utils";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { z } from "zod";
import { BackLink } from "@/components/back-link.tsx";
import { QueryView } from "@/components/query-view.tsx";
import { api, unwrap } from "@/lib/api.ts";
import { useDecision } from "@/lib/use-decision.ts";
import { BackToOrigin, useOrigin } from "../../-came-from.tsx";
import { AgentAccess } from "../-components/agent-access.tsx";
import { CaseAppointments } from "../-components/case-appointments.tsx";
import { CaseStatusBadge, SealedBadge } from "../-components/case-badges.tsx";
import { CaseDeadlines } from "../-components/case-deadlines.tsx";
import { CaseDocuments } from "../-components/case-documents.tsx";
import { CaseFacts } from "../-components/case-facts.tsx";
import { CaseFees } from "../-components/case-fees.tsx";
import { CaseNotices, PendingNotices } from "../-components/case-notices.tsx";
import { CaseTimeline } from "../-components/case-timeline.tsx";
import { Proceedings } from "../-components/proceedings.tsx";
import { AREA } from "../-labels.ts";
import {
	type CaseDetail,
	caseDeadlinesQuery,
	caseQuery,
	casesKey,
} from "../-queries.ts";

const TABS = [
	{ value: "resumo", label: "Resumo" },
	{ value: "historico", label: "Histórico" },
	{ value: "publicacoes", label: "Publicações" },
	{ value: "documentos", label: "Documentos" },
] as const;

const tab = z.enum(["resumo", "historico", "publicacoes", "documentos"]);

export const Route = createFileRoute("/_app/casos/$id/")({
	validateSearch: z.object({
		aba: tab.optional().catch(undefined),
		/** De onde a pessoa veio, para o link de voltar continuar certo depois de passar por outra tela. */
		cliente: z.uuid().optional().catch(undefined),
		compromisso: z.uuid().optional().catch(undefined),
	}),
	head: () => ({ meta: [{ title: "Caso · Rito" }] }),
	component: CasePage,
});

function CasePage() {
	const { id } = Route.useParams();
	const found = useQuery(caseQuery(id));
	return (
		<>
			<Back data={found.data} />
			<QueryView query={found}>
				{(data) => <CaseHub key={data.id} data={data} />}
			</QueryView>
		</>
	);
}

function Back({ data }: { data: CaseDetail | undefined }) {
	const { cliente, compromisso } = Route.useSearch();
	const origin = useOrigin({ to: "/casos", label: "Casos" });
	if (cliente) {
		const client = data?.clients.find(({ id }) => id === cliente);
		return (
			<BackLink to="/clientes/$id" params={{ id: cliente }}>
				{client?.name ?? "Cliente"}
			</BackLink>
		);
	}
	if (compromisso) {
		return (
			<BackLink to="/agenda" search={{ id: compromisso }}>
				Compromisso
			</BackLink>
		);
	}
	return <BackToOrigin {...origin} />;
}

function CaseHub({ data }: { data: CaseDetail }) {
	const { aba = "resumo" } = Route.useSearch();
	const navigate = Route.useNavigate();
	const show = (next: z.output<typeof tab>) =>
		void navigate({
			replace: true,
			resetScroll: false,
			search: (previous) => ({
				...previous,
				aba: next === "resumo" ? undefined : next,
			}),
		});
	return (
		<>
			<PageHeader
				title={data.title}
				className="mb-4"
				description={
					<span className="flex flex-wrap items-center gap-2">
						<CaseStatusBadge status={data.status} />
						<Badge>{AREA[data.area]}</Badge>
						{data.proceedings.some(({ sealed }) => sealed) && <SealedBadge />}
					</span>
				}
				actions={
					<>
						<Link
							to="/casos/$id/editar"
							params={{ id: data.id }}
							className={cn(buttonVariants({ variant: "outline" }))}
						>
							Editar
						</Link>
						<CloseOrReopen data={data} />
					</>
				}
			/>
			<Tabs value={aba} onValueChange={(value) => show(tab.parse(value))}>
				<TabsList>
					{TABS.map(({ value, label }) => (
						<TabsTab key={value} value={value}>
							{label}
						</TabsTab>
					))}
				</TabsList>
				<TabsPanel value="resumo" className="space-y-6">
					{data.urgencyNotes && (
						<Notice tone="warning" title="Urgência">
							<p className="whitespace-pre-line">{data.urgencyNotes}</p>
						</Notice>
					)}
					<PendingNotices caseId={data.id} onOpen={() => show("publicacoes")} />
					<div className="grid items-start gap-6 md:grid-cols-2">
						<CaseDeadlines data={data} />
						<CaseAppointments data={data} />
					</div>
					<Proceedings data={data} />
					<CaseFacts data={data} />
					<CaseFees caseId={data.id} />
					<AgentAccess data={data} />
				</TabsPanel>
				<TabsPanel value="historico">
					<CaseTimeline data={data} />
				</TabsPanel>
				<TabsPanel value="publicacoes">
					<CaseNotices caseId={data.id} />
				</TabsPanel>
				<TabsPanel value="documentos">
					<CaseDocuments caseId={data.id} caseTitle={data.title} />
				</TabsPanel>
			</Tabs>
		</>
	);
}

function CloseOrReopen({ data }: { data: CaseDetail }) {
	const decide = useDecision(casesKey);
	const deadlines = useQuery(caseDeadlinesQuery(data.id));
	const params = { params: { path: { id: data.id } } };
	if (data.status === "closed") {
		return (
			<ConfirmAction
				trigger={<Button variant="outline">Reabrir caso</Button>}
				title="Reabrir este caso?"
				description="Ele volta para a situação “Em andamento”."
				confirmLabel="Reabrir caso"
				onConfirm={() =>
					decide(
						() => unwrap(api.POST("/cases/{id}/reopen", params)),
						"Caso reaberto.",
					)
				}
			/>
		);
	}
	const pending = deadlines.data?.length ?? 0;
	return (
		<ConfirmAction
			trigger={<Button variant="outline">Encerrar caso</Button>}
			title="Encerrar este caso?"
			description={
				<div className="space-y-2">
					{pending > 0 && (
						<p className="text-destructive font-medium">
							{pending === 1
								? "Este caso ainda tem 1 prazo por resolver."
								: `Este caso ainda tem ${pending} prazos por resolver.`}{" "}
							Encerrar não resolve os prazos.
						</p>
					)}
					{deadlines.isError && (
						<p className="text-destructive font-medium">
							Não foi possível conferir se ainda há prazos por resolver.
						</p>
					)}
					<p>
						O Rito continua acompanhando os processos e avisando das
						publicações. Você pode reabrir quando quiser.
					</p>
				</div>
			}
			confirmLabel="Encerrar caso"
			onConfirm={() =>
				decide(
					() => unwrap(api.POST("/cases/{id}/close", params)),
					"Caso encerrado.",
				)
			}
		/>
	);
}
