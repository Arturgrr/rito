import { Button } from "@rito/ui/components/button";
import { Card, CardHeader, CardTitle } from "@rito/ui/components/card";
import { CopyButton } from "@rito/ui/components/copy-button";
import { Notice } from "@rito/ui/components/notice";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ExternalLinkIcon } from "lucide-react";
import { type ReactNode, useState } from "react";
import { BackLink } from "@/components/back-link.tsx";
import { NoteDialog } from "@/components/note-dialog.tsx";
import { QueryView } from "@/components/query-view.tsx";
import { api, unwrap } from "@/lib/api.ts";
import { formatCnj, formatInstant, todayInOffice } from "@/lib/format.ts";
import { formatDayWithWeekday } from "@/lib/relative-date.ts";
import { useActorName } from "@/lib/use-actor-name.ts";
import { useDecision } from "@/lib/use-decision.ts";
import { useSeenVersion } from "@/lib/use-seen-version.ts";
import { CaseLink } from "../../prazos/-components/case-link.tsx";
import { Warnings } from "../../prazos/-components/warnings.tsx";
import { noticeDeadlinesQuery } from "../../prazos/-queries.ts";
import {
	checkBeforeHandling,
	DEFAULT_CHOICE,
	pickUnconfirmed,
	refreshDeadlinesSoon,
	toDismiss,
} from "../-handling.ts";
import {
	type NoticeDetail as Detail,
	type ListSearch,
	noticeQuery,
	noticesKey,
} from "../-queries.ts";
import { DismissFields } from "./dismiss-fields.tsx";
import { LinkToCase } from "./link-to-case.tsx";
import { NoticeBadges } from "./notice-badges.tsx";
import { NoticeCommunications } from "./notice-communications.tsx";
import { NoticeDeadlines } from "./notice-deadlines.tsx";
import { NoticeHistory } from "./notice-history.tsx";

const linkClass = "text-primary underline underline-offset-4";

export function NoticeDetail({
	id,
	listSearch,
}: {
	id: string;
	/** Filtros da lista de onde a pessoa veio, para voltar ao mesmo lugar. */
	listSearch: ListSearch;
}) {
	const notice = useQuery(noticeQuery(id));
	return (
		<>
			<BackLink to="/publicacoes" search={listSearch}>
				Publicações
			</BackLink>
			<QueryView query={notice}>
				{(data) => <Content key={data.id} notice={data} />}
			</QueryView>
		</>
	);
}

function Content({ notice }: { notice: Detail }) {
	const { seen, changed, accept } = useSeenVersion(notice.version);
	const rectification = notice.history
		.filter(({ action }) => action === "rectified")
		.at(-1);
	return (
		<div className="space-y-6">
			<header>
				<h1 className="text-2xl leading-tight font-semibold wrap-anywhere">
					{notice.kind}, {notice.courtCode}
				</h1>
				{notice.court && (
					<p className="text-muted-foreground mt-1">{notice.court}</p>
				)}
				<div className="mt-3 flex flex-wrap gap-2">
					<NoticeBadges notice={notice} />
				</div>
			</header>

			{changed && (
				<Notice
					tone="danger"
					title="O tribunal alterou esta publicação enquanto você lia"
				>
					<p>O texto abaixo já é o novo. Leia de novo antes de decidir.</p>
					<Button variant="outline" size="sm" onClick={() => accept()}>
						Já li o texto novo
					</Button>
				</Notice>
			)}
			{!changed && rectification && (
				<Notice tone="info" title="O tribunal já alterou esta publicação">
					<p>
						Mudou em {formatInstant(rectification.at)}. O texto abaixo é o novo;
						o anterior está no histórico, no fim da tela.
					</p>
				</Notice>
			)}
			{notice.status === "cancelled" && (
				<Notice tone="danger" title="O tribunal cancelou esta publicação">
					<p>
						Os prazos que saíram dela continuam no Rito até você decidir.
						Confira o processo antes de dispensar algum.
					</p>
				</Notice>
			)}
			{notice.ownershipDoubtful && (
				<Notice tone="warning" title="Confira se esta publicação é sua">
					<p>
						O número da OAB bate, mas o nome ou a letra que o tribunal informou
						é diferente. Se for sua, vincule ao caso. Se não for, marque como
						tratada.
					</p>
				</Notice>
			)}
			{notice.republicationOf && (
				<Notice tone="info" title="Esta decisão já tinha sido publicada antes">
					<p>
						O prazo pode ter recomeçado.{" "}
						<Link
							to="/publicacoes"
							search={{ id: notice.republicationOf }}
							className={linkClass}
						>
							Ver a primeira publicação
						</Link>
					</p>
				</Notice>
			)}

			<div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
				<div className="space-y-6">
					<Card>
						<CardHeader>
							<CardTitle>Texto da publicação</CardTitle>
						</CardHeader>
						<p className="leading-relaxed wrap-anywhere whitespace-pre-wrap">
							{notice.text}
						</p>
					</Card>
					<NoticeDeadlines notice={notice} />
				</div>
				<div className="space-y-6">
					{!changed && <Decision notice={notice} version={seen} />}
					<Facts notice={notice} />
				</div>
			</div>

			<div>
				<NoticeCommunications notice={notice} />
				<NoticeHistory history={notice.history} />
			</div>
		</div>
	);
}

function Decision({ notice, version }: { notice: Detail; version: number }) {
	const decide = useDecision(noticesKey);
	const actorName = useActorName();
	const deadlines = useQuery(noticeDeadlinesQuery(notice.id));
	const known = deadlines.isError ? undefined : deadlines.data;
	const check = checkBeforeHandling(known);
	const unconfirmed = pickUnconfirmed(known ?? []);
	const [choice, setChoice] = useState(DEFAULT_CHOICE);
	const queryClient = useQueryClient();
	const path = { id: notice.id };

	if (notice.handled) {
		return (
			<Card>
				<div>
					<h2 className="text-xl font-semibold">Tratada</h2>
					{notice.handledAt && (
						<p className="text-muted-foreground mt-1">
							{actorName("user", notice.handledBy)},{" "}
							{formatInstant(notice.handledAt)}
						</p>
					)}
				</div>
				{notice.handledNote && (
					<p className="wrap-anywhere whitespace-pre-wrap">
						{notice.handledNote}
					</p>
				)}
				<NoteDialog
					trigger={
						<Button variant="outline">Voltar para esperando decisão</Button>
					}
					title="Voltar para esperando decisão?"
					description="A publicação volta para a lista e para a tela Hoje."
					noteLabel="Motivo"
					confirmLabel="Voltar para a lista"
					onConfirm={(note) =>
						decide(
							() =>
								unwrap(
									api.POST("/courts/notices/{id}/unhandle", {
										params: { path },
										body: { note },
									}),
								),
							"A publicação voltou para a lista.",
						)
					}
				/>
			</Card>
		);
	}

	return (
		<Card>
			<h2 className="text-xl font-semibold">O que fazer com ela</h2>
			<p>
				Leia o texto, confira os prazos e marque como tratada. Isso vale só no
				Rito: não registra ciência no tribunal.
			</p>
			<NoteDialog
				trigger={<Button>Marcar como tratada</Button>}
				title="Marcar como tratada?"
				description="Ela sai da lista de publicações esperando decisão."
				noteLabel="O que foi decidido"
				confirmLabel="Marcar como tratada"
				onConfirm={async (note) => {
					const dismiss = toDismiss(choice, unconfirmed);
					const handled = await decide(
						() =>
							unwrap(
								api.POST("/courts/notices/{id}/handle", {
									params: { path },
									body: { version, note, dismiss },
								}),
							),
						"Publicação marcada como tratada.",
					);
					if (handled) refreshDeadlinesSoon(queryClient);
				}}
			>
				{check && (
					<Notice tone="warning" title={check.title}>
						<p>{check.message}</p>
					</Notice>
				)}
				<DismissFields
					unconfirmed={unconfirmed}
					choice={choice}
					onChange={setChoice}
				/>
			</NoteDialog>
		</Card>
	);
}

function Facts({ notice }: { notice: Detail }) {
	const { cnjNumber, rawNumber, caseId, link, dateWarnings } = notice;
	return (
		<Card>
			<dl className="space-y-4">
				<Fact
					label={
						// A cadastrada à mão pode ter saído em outro diário.
						notice.origin === "djen"
							? "Disponibilizada no DJEN"
							: "Disponibilizada"
					}
				>
					{formatDayWithWeekday(notice.availableOn)}
				</Fact>
				<Fact
					label={
						notice.publishedOn > todayInOffice()
							? "Será considerada publicada em"
							: "Publicada"
					}
				>
					{formatDayWithWeekday(notice.publishedOn)}
				</Fact>
				{dateWarnings.length > 0 && (
					<Notice tone="warning" title="Confira a data">
						<Warnings items={dateWarnings} />
					</Notice>
				)}
				<Fact label="Processo">
					{cnjNumber ? (
						<>
							<span className="tabular-nums">{formatCnj(cnjNumber)}</span>
							<CopyButton
								text={formatCnj(cnjNumber)}
								size="sm"
								className="mt-1"
							/>
						</>
					) : (
						(rawNumber ?? "Não informado")
					)}
				</Fact>
				<Fact label="Caso">
					{caseId ? (
						<CaseLink id={caseId} title={notice.caseTitle} />
					) : (
						"Sem caso vinculado"
					)}
					<LinkToCase notice={notice} />
				</Fact>
				{notice.className && <Fact label="Classe">{notice.className}</Fact>}
				{notice.documentType && (
					<Fact label="Documento">{notice.documentType}</Fact>
				)}
			</dl>
			{link && (
				<a
					href={link}
					target="_blank"
					rel="noreferrer"
					className={`${linkClass} inline-flex items-center gap-2 self-start`}
				>
					Abrir no site do tribunal
					<ExternalLinkIcon aria-hidden className="size-4" />
				</a>
			)}
		</Card>
	);
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
	return (
		<div>
			<dt className="text-muted-foreground text-sm">{label}</dt>
			<dd className="flex flex-col items-start gap-1 wrap-anywhere">
				{children}
			</dd>
		</div>
	);
}
