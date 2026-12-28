import { Badge } from "@rito/ui/components/badge";
import { Button, buttonVariants } from "@rito/ui/components/button";
import { Notice } from "@rito/ui/components/notice";
import { PageHeader } from "@rito/ui/components/page-header";
import { cn } from "@rito/ui/lib/utils";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArrowLeftIcon, PencilIcon } from "lucide-react";
import { useState } from "react";
import { AgentBadge } from "@/components/agent-badge.tsx";
import { QueryView } from "@/components/query-view.tsx";
import {
	caseSummaryQuery,
	useCaseTitles,
	useClientNames,
} from "@/lib/case-client.ts";
import { formatCivilDate, formatInstant } from "@/lib/format.ts";
import { useMemberName } from "@/lib/members.ts";
import { useSeenVersion } from "@/lib/use-seen-version.ts";
import { DiffView } from "./-diff-view.tsx";
import {
	ApproveButton,
	DeleteDraftButton,
	DetailsDialog,
	DownloadButton,
	FilingDialog,
	ReopenButton,
} from "./-document-actions.tsx";
import { KIND, STATUS } from "./-labels.ts";
import { FilledPaper } from "./-paper.tsx";
import {
	type DocumentDetails,
	type DocumentWithContent,
	previewQuery,
	versionQuery,
} from "./-queries.ts";
import { Versions } from "./-versions.tsx";

export function DocumentReader({
	current,
	oldVersion,
}: {
	current: DocumentWithContent;
	oldVersion: number | undefined;
}) {
	const { document } = current;
	const latest = document.latestVersion.number;
	const { seen, changed, accept } = useSeenVersion(latest);
	const shown = oldVersion ?? seen;
	return (
		<>
			<Link
				to="/documentos"
				className="text-muted-foreground hover:text-foreground mb-3 inline-flex min-h-11 items-center gap-2"
			>
				<ArrowLeftIcon aria-hidden className="size-5" />
				Documentos
			</Link>
			<PageHeader
				title={document.title}
				description={<Summary document={document} />}
				className="mb-5"
			/>
			<div className="grid items-start gap-6 lg:grid-cols-[1fr_17rem]">
				<div className="min-w-0 space-y-5">
					{oldVersion === undefined || oldVersion >= latest ? (
						<CurrentVersion
							document={document}
							version={seen}
							changed={changed}
							onAccept={() => accept()}
						/>
					) : (
						<OldVersion current={current} number={oldVersion} />
					)}
				</div>
				<div className="space-y-6">
					<Versions id={document.id} latest={latest} shown={shown} />
					{document.status === "draft" && (
						<div className="flex flex-col items-start gap-2">
							<DetailsDialog document={document} />
							<DeleteDraftButton id={document.id} />
						</div>
					)}
				</div>
			</div>
		</>
	);
}

function Summary({ document }: { document: DocumentDetails }) {
	const { caseId, clientId, approval, filing } = document;
	const caseTitles = useCaseTitles([caseId]);
	const clientNames = useClientNames([clientId]);
	const memberName = useMemberName();
	const status = STATUS[document.status];
	const linkClass = "underline underline-offset-4 hover:no-underline";
	return (
		<>
			<span className="flex flex-wrap items-center gap-x-3 gap-y-1">
				<Badge tone={status.tone}>{status.label}</Badge>
				{KIND[document.kind]}
				{caseId && (
					<Link to="/casos/$id" params={{ id: caseId }} className={linkClass}>
						{caseTitles.get(caseId)}
					</Link>
				)}
				{clientId && (
					<Link
						to="/clientes/$id"
						params={{ id: clientId }}
						className={linkClass}
					>
						{clientNames.get(clientId)}
					</Link>
				)}
			</span>
			{filing ? (
				<span className="mt-1 block">
					Protocolo {filing.protocolNumber}, em{" "}
					{formatCivilDate(filing.filedOn)}
				</span>
			) : (
				approval && (
					<span className="mt-1 block">
						Aprovado por {memberName(approval.userId)} em{" "}
						{formatInstant(approval.approvedAt)}
					</span>
				)
			)}
		</>
	);
}

function CurrentVersion({
	document,
	version,
	changed,
	onAccept,
}: {
	document: DocumentDetails;
	version: number;
	changed: boolean;
	onAccept: () => void;
}) {
	const { id, status, latestVersion } = document;
	const preview = useQuery(previewQuery(id, version));
	const missing = preview.data?.missingFields ?? [];
	return (
		<>
			{changed && (
				<Notice tone="warning" title="Este documento mudou agora há pouco">
					<p>
						A versão {latestVersion.number} foi{" "}
						{latestVersion.authorKind === "agent"
							? "escrita por agente de IA"
							: "salva"}{" "}
						depois que você abriu esta tela.
					</p>
					<Button variant="outline" onClick={onAccept}>
						Ver a versão {latestVersion.number}
					</Button>
				</Notice>
			)}
			{!changed &&
				status === "draft" &&
				latestVersion.authorKind === "agent" && (
					<Notice tone="warning" title="Texto escrito por agente de IA">
						Confira fatos, leis e julgados citados antes de aprovar.
					</Notice>
				)}
			{status === "draft" && missing.length > 0 && (
				<MissingFields document={document} missing={missing} />
			)}
			<div className="flex flex-wrap gap-3">
				{status === "draft" && (
					<>
						<Link
							to="/documentos/$id"
							params={{ id }}
							search={{ modo: "editar" }}
							className={buttonVariants()}
						>
							<PencilIcon aria-hidden />
							Editar texto
						</Link>
						<ApproveButton
							document={document}
							version={version}
							disabled={changed || !preview.data || missing.length > 0}
						/>
					</>
				)}
				{status === "approved" && (
					<FilingDialog
						document={document}
						trigger={<Button>Registrar protocolo</Button>}
					/>
				)}
				<DownloadButton document={document} version={version} />
				{status === "approved" && <ReopenButton id={id} />}
				{status === "filed" && (
					<FilingDialog
						document={document}
						trigger={<Button variant="outline">Corrigir protocolo</Button>}
					/>
				)}
			</div>
			<QueryView query={preview}>
				{({ html }) => <FilledPaper html={html} />}
			</QueryView>
		</>
	);
}

function MissingFields({
	document: { caseId, clientId },
	missing,
}: {
	document: DocumentDetails;
	missing: readonly { field: string; label: string; reason: string }[];
}) {
	const legalCase = useQuery({
		...caseSummaryQuery(caseId ?? ""),
		enabled: caseId !== null && clientId === null,
	});
	const [only, ...others] = legalCase.data?.clientIds ?? [];
	const client = clientId ?? (others.length === 0 ? only : undefined);
	const about = (prefix: string) =>
		missing.some(({ field }) => field.startsWith(prefix));
	return (
		<Notice
			tone="warning"
			title={
				missing.length === 1
					? "Falta 1 dado para poder aprovar"
					: `Faltam ${missing.length} dados para poder aprovar`
			}
		>
			<ul className="space-y-1">
				{missing.map(({ field, label, reason }) => (
					<li key={field}>
						<strong className="font-semibold">{label}.</strong> {reason}
					</li>
				))}
			</ul>
			<div className="flex flex-wrap gap-3 empty:hidden">
				{about("cliente.") && client && (
					<Link
						to="/clientes/$id"
						params={{ id: client }}
						className={cn(buttonVariants({ variant: "outline" }))}
					>
						Abrir o cadastro do cliente
					</Link>
				)}
				{about("advogado.") && (
					<Link
						to="/configuracoes/oabs"
						className={cn(buttonVariants({ variant: "outline" }))}
					>
						Ver as OABs do escritório
					</Link>
				)}
			</div>
		</Notice>
	);
}

function OldVersion({
	current,
	number,
}: {
	current: DocumentWithContent;
	number: number;
}) {
	const { document, content } = current;
	const { id } = document;
	const latest = document.latestVersion.number;
	const [comparing, setComparing] = useState(false);
	const old = useQuery(versionQuery(id, number));
	const preview = useQuery(previewQuery(id, number));
	return (
		<>
			<Notice
				tone="info"
				title={`Você está vendo a versão ${number}. A atual é a ${latest}.`}
			>
				<div className="flex flex-wrap items-center gap-3 pt-1">
					<Link
						to="/documentos/$id"
						params={{ id }}
						search={{}}
						className={cn(buttonVariants({ variant: "outline" }))}
					>
						Voltar à atual
					</Link>
					<Button
						variant="outline"
						aria-pressed={comparing}
						onClick={() => setComparing((on) => !on)}
					>
						{comparing ? "Ver o texto inteiro" : "Comparar com a atual"}
					</Button>
					{document.status === "draft" && (
						<Link
							to="/documentos/$id"
							params={{ id }}
							search={{ modo: "editar", versao: number }}
							className={cn(buttonVariants({ variant: "outline" }))}
						>
							Usar este texto de novo
						</Link>
					)}
				</div>
			</Notice>
			{old.data?.version.authorKind === "agent" && <AgentBadge />}
			{comparing ? (
				<QueryView query={old}>
					{(version) => <DiffView before={version.content} after={content} />}
				</QueryView>
			) : (
				<QueryView query={preview}>
					{({ html }) => <FilledPaper html={html} />}
				</QueryView>
			)}
		</>
	);
}
