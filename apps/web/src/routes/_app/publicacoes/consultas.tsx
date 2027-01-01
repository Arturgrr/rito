import { Badge } from "@rito/ui/components/badge";
import { Button, buttonVariants } from "@rito/ui/components/button";
import { Card, CardHeader, CardTitle } from "@rito/ui/components/card";
import { ConfirmAction } from "@rito/ui/components/confirm-action";
import { PageHeader } from "@rito/ui/components/page-header";
import { cn } from "@rito/ui/lib/utils";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { BackLink } from "@/components/back-link.tsx";
import { Disclosure } from "@/components/disclosure.tsx";
import { QueryView } from "@/components/query-view.tsx";
import { api, unwrap } from "@/lib/api.ts";
import { formatCivilDate, formatCnj, formatInstant } from "@/lib/format.ts";
import { describeInstant } from "@/lib/relative-date.ts";
import { useDecision } from "@/lib/use-decision.ts";
import { SyncNow } from "./-components/sync-now.tsx";
import { SyncStatus } from "./-components/sync-status.tsx";
import { courtsKey, type SyncOverview, syncQuery } from "./-queries.ts";
import {
	describeOab,
	describeStuckDays,
	parseLeftOut,
	parseMissing,
	plainError,
	summarizeSync,
	targetStatus,
} from "./-sync.ts";

export const Route = createFileRoute("/_app/publicacoes/consultas")({
	head: () => ({ meta: [{ title: "Consultas aos tribunais · Rito" }] }),
	component: Sync,
});

type Target = SyncOverview["targets"][number];
type Problem = SyncOverview["problems"][number];

const STATUS = {
	ok: { tone: "success", label: "Em dia" },
	late: { tone: "danger", label: "Atrasada" },
	failing: { tone: "danger", label: "Com falha" },
	never_ran: { tone: "warning", label: "Ainda não consultada" },
} as const;

const SOURCES = {
	djen: "DJEN",
	datajud: "DataJud",
	eproc: "eproc",
	pje: "PJe",
} as const;

function Sync() {
	const sync = useQuery(syncQuery);
	const fix = sync.isSuccess ? summarizeSync(sync.data).fix : "sync";
	return (
		<div className="max-w-3xl">
			<BackLink to="/publicacoes">Publicações</BackLink>
			<PageHeader
				title="Consultas aos tribunais"
				description="O Rito procura publicações no DJEN várias vezes por dia, sozinho."
			/>
			<div className="space-y-6">
				<SyncStatus details={false} />
				{/* Se o que resolve é consultar, o próprio aviso já traz o botão. */}
				{(fix === null || fix === "read-details") && <SyncNow />}
				<QueryView query={sync}>
					{(data) => (
						<>
							<Problems items={data.problems} />
							<Targets
								title="Publicações (DJEN)"
								items={data.targets.filter(({ source }) => source === "djen")}
							/>
							<Datajud overview={data} />
						</>
					)}
				</QueryView>
			</div>
		</div>
	);
}

function Problems({ items }: { items: readonly Problem[] }) {
	return (
		<>
			<ProblemList
				title="Registros que o Rito não conseguiu ler"
				description="O tribunal enviou, mas o Rito não entendeu o conteúdo. Pode ser uma publicação sua."
				items={items.filter(({ kind }) => kind === "unreadable")}
			/>
			<ProblemList
				title="Publicações que sumiram do DJEN"
				description="O Rito já tinha recebido, mas o DJEN deixou de mostrar. Pode ser falha do DJEN ou o tribunal pode ter retirado. Elas continuam no Rito, com os prazos."
				items={items.filter(({ kind }) => kind === "missing")}
			/>
			<ProblemList
				title="Publicações de outra pessoa com o mesmo número de OAB"
				description="O número é igual ao seu, mas a letra e o nome são diferentes. O Rito deixou de fora. Se alguma for sua, cadastre-a à mão."
				items={items.filter(({ kind }) => kind === "not_yours")}
			/>
		</>
	);
}

function ProblemList({
	title,
	description,
	items,
}: {
	title: string;
	description: string;
	items: readonly Problem[];
}) {
	if (items.length === 0) return null;
	return (
		<Card>
			<CardHeader>
				<CardTitle description={description}>
					{title} ({items.length})
				</CardTitle>
			</CardHeader>
			<ul className="divide-y">
				{items.map((problem) => (
					<li key={problem.id} className="space-y-3 py-4 first:pt-0 last:pb-0">
						<ProblemItem problem={problem} />
					</li>
				))}
			</ul>
		</Card>
	);
}

function ProblemItem({ problem }: { problem: Problem }) {
	if (problem.kind === "missing") return <Missing problem={problem} />;
	if (problem.kind === "not_yours") return <LeftOut problem={problem} />;
	return <Unreadable problem={problem} />;
}

function LeftOut({ problem }: { problem: Problem }) {
	const known = parseLeftOut(problem.raw);
	const process = known?.processo;
	return (
		<>
			<div>
				<p className="font-medium">
					{known
						? `${known.tribunal}, disponibilizada em ${formatCivilDate(known.disponibilizacao)}`
						: `${SOURCES[problem.source]}, recebida em ${formatInstant(problem.foundAt)}`}
				</p>
				<p className="text-muted-foreground wrap-anywhere">
					{process &&
						`Processo ${/^\d{20}$/.test(process) ? formatCnj(process) : process}. `}
					{known?.orgao && `${known.orgao}.`}
				</p>
			</div>
			<Disclosure title="Ver a publicação">
				<p className="bg-muted max-h-96 overflow-auto rounded-lg p-3 wrap-anywhere whitespace-pre-wrap">
					{known?.texto ?? problem.raw}
				</p>
			</Disclosure>
			<div className="flex flex-wrap gap-3">
				<Resolve
					problem={problem}
					label="Já conferi"
					description="O aviso some. Se a publicação for sua, cadastre-a à mão antes, para o Rito criar o prazo."
				/>
				<Link
					to="/publicacoes/nova"
					className={cn(buttonVariants({ variant: "outline" }))}
				>
					Cadastrar publicação
				</Link>
			</div>
		</>
	);
}

function Unreadable({ problem }: { problem: Problem }) {
	return (
		<>
			<div>
				<p className="font-medium">
					{SOURCES[problem.source]}, recebido em{" "}
					{formatInstant(problem.foundAt)}
				</p>
				<p className="text-muted-foreground wrap-anywhere">
					Motivo: {problem.reason}
				</p>
			</div>
			<Disclosure title="Ver o que o tribunal enviou">
				<pre className="bg-muted max-h-96 overflow-auto rounded-lg p-3 font-mono text-sm wrap-anywhere whitespace-pre-wrap">
					{problem.raw}
				</pre>
			</Disclosure>
			<div className="flex flex-wrap gap-3">
				<Resolve
					problem={problem}
					description="O aviso some. Se for uma publicação sua, cadastre-a à mão antes, para o Rito criar o prazo."
				/>
				<Link
					to="/publicacoes/nova"
					className={cn(buttonVariants({ variant: "outline" }))}
				>
					Cadastrar publicação
				</Link>
			</div>
		</>
	);
}

function Missing({ problem }: { problem: Problem }) {
	const known = parseMissing(problem.raw);
	return (
		<>
			<div>
				<p className="font-medium">
					{known
						? `${known.courtCode}, disponibilizada em ${formatCivilDate(known.availableOn)}`
						: SOURCES[problem.source]}
				</p>
				<p className="text-muted-foreground wrap-anywhere">
					{known?.cnjNumber && `Processo ${formatCnj(known.cnjNumber)}. `}
					{known?.court && `${known.court}. `}
					Sumiu em {formatInstant(problem.foundAt)}.
				</p>
			</div>
			<div className="flex flex-wrap gap-3">
				<Resolve
					problem={problem}
					description="O aviso some. A publicação e os prazos dela continuam no Rito: se o tribunal retirou a publicação, decida sobre os prazos."
				/>
				{known?.cnjNumber && (
					<Link
						to="/publicacoes"
						search={{ situacao: "todas", busca: known.cnjNumber }}
						className={cn(buttonVariants({ variant: "outline" }))}
					>
						Ver as publicações do processo
					</Link>
				)}
			</div>
		</>
	);
}

function Resolve({
	problem,
	description,
	label = "Já conferi no tribunal",
}: {
	problem: Problem;
	description: string;
	label?: string;
}) {
	const decide = useDecision(courtsKey);
	return (
		<ConfirmAction
			trigger={<Button variant="outline">{label}</Button>}
			title="Marcar como conferido?"
			description={description}
			confirmLabel="Marcar como conferido"
			onConfirm={() =>
				decide(
					() =>
						unwrap(
							api.POST("/courts/sync/problems/{id}/resolve", {
								params: { path: { id: problem.id } },
							}),
						),
					"Registro marcado como conferido.",
				)
			}
		/>
	);
}

function Targets({
	title,
	items,
}: {
	title: string;
	items: readonly Target[];
}) {
	return (
		<Card>
			<CardHeader>
				<CardTitle>{title}</CardTitle>
			</CardHeader>
			{items.length === 0 ? (
				<p>
					Nenhuma OAB ou processo sendo consultado.{" "}
					<Link
						to="/configuracoes/oabs"
						className="text-primary underline underline-offset-4"
					>
						Conferir as OABs cadastradas
					</Link>
				</p>
			) : (
				<ul className="divide-y">
					{[...items].sort(byKindAndKey).map((target) => (
						<TargetItem key={target.id} target={target} />
					))}
				</ul>
			)}
		</Card>
	);
}

/** Ordem fixa: as linhas não trocam de lugar a cada consulta. */
const byKindAndKey = (a: Target, b: Target) =>
	a.kind.localeCompare(b.kind) || a.key.localeCompare(b.key);

function TargetItem({ target }: { target: Target }) {
	const current = targetStatus(target);
	const status = STATUS[current];
	return (
		<li className="space-y-1 py-3 first:pt-0 last:pb-0">
			<div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
				<p className="font-medium tabular-nums">
					{target.kind === "oab" ? describeOab(target.key) : "Processo "}
					{target.kind === "proceeding" && (
						<span className="whitespace-nowrap">{formatCnj(target.key)}</span>
					)}
				</p>
				<Badge tone={status.tone}>{status.label}</Badge>
			</div>
			<p className="text-muted-foreground">
				{target.lastSuccessAt
					? `Última consulta completa ${describeInstant(target.lastSuccessAt)}.`
					: "Nenhuma consulta completa até agora."}
				{target.coveredFrom &&
					target.coveredThrough &&
					` Lido de ${formatCivilDate(target.coveredFrom)} até ${formatCivilDate(target.coveredThrough)}.`}
			</p>
			{target.stuckDays.length > 0 && (
				<p className="font-medium">{describeStuckDays(target.stuckDays)}</p>
			)}
			{current !== "ok" && (
				<p>
					{target.failingSince &&
						`Com falha desde ${formatInstant(target.failingSince)}. `}
					{target.stuckDays.length === 0 &&
						target.lastError &&
						`${plainError(target.lastError)} `}
					{Date.parse(target.nextAttemptAt) > Date.now() &&
						`Próxima tentativa ${describeInstant(target.nextAttemptAt)}.`}
				</p>
			)}
		</li>
	);
}

/** Só complementa: nada aqui diz se há publicação nova. */
function Datajud({ overview }: { overview: SyncOverview }) {
	const source = overview.sources.find((item) => item.source === "datajud");
	if (!source) return null;
	const items = overview.targets.filter((item) => item.source === "datajud");
	return (
		<Card>
			<CardHeader>
				<CardTitle description="Traz andamentos dos processos, com atraso de dias ou semanas. Não traz publicações.">
					Andamentos (DataJud)
				</CardTitle>
				<Badge tone={source.status === "ok" ? "success" : "neutral"}>
					{STATUS[source.status].label}
				</Badge>
			</CardHeader>
			{source.detail && <p>{plainError(source.detail)}</p>}
			{items.length > 0 && (
				<Disclosure title="Ver por processo">
					<ul className="divide-y">
						{items.map((target) => (
							<TargetItem key={target.id} target={target} />
						))}
					</ul>
				</Disclosure>
			)}
		</Card>
	);
}
