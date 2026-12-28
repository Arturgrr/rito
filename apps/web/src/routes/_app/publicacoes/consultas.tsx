import { Badge } from "@rito/ui/components/badge";
import { Button, buttonVariants } from "@rito/ui/components/button";
import { Card, CardHeader, CardTitle } from "@rito/ui/components/card";
import { ConfirmAction } from "@rito/ui/components/confirm-action";
import { PageHeader } from "@rito/ui/components/page-header";
import { toast } from "@rito/ui/components/toast";
import { cn } from "@rito/ui/lib/utils";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { BackLink } from "@/components/back-link.tsx";
import { Disclosure } from "@/components/disclosure.tsx";
import { QueryView } from "@/components/query-view.tsx";
import { api, unwrap } from "@/lib/api.ts";
import { formatCivilDate, formatCnj, formatInstant } from "@/lib/format.ts";
import { describeInstant } from "@/lib/relative-date.ts";
import { SyncNow } from "./-components/sync-now.tsx";
import { SyncStatus } from "./-components/sync-status.tsx";
import { courtsKey, type SyncOverview, syncQuery } from "./-queries.ts";
import { summarizeSync } from "./-sync.ts";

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
	// Com problema, o próprio aviso já traz o botão de consultar.
	const reliable = sync.isSuccess && summarizeSync(sync.data).reliable;
	return (
		<div className="max-w-3xl">
			<BackLink to="/publicacoes">Publicações</BackLink>
			<PageHeader
				title="Consultas aos tribunais"
				description="O Rito procura publicações no DJEN várias vezes por dia, sozinho."
			/>
			<div className="space-y-6">
				<SyncStatus details={false} />
				{reliable && <SyncNow />}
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
	const queryClient = useQueryClient();
	const resolve = useMutation({
		mutationFn: (id: string) =>
			unwrap(
				api.POST("/courts/sync/problems/{id}/resolve", {
					params: { path: { id } },
				}),
			),
		async onSuccess() {
			await queryClient.invalidateQueries({ queryKey: courtsKey });
			toast.success("Registro marcado como conferido.");
		},
	});
	if (items.length === 0) return null;
	return (
		<Card>
			<CardHeader>
				<CardTitle description="O tribunal enviou, mas o Rito não entendeu o conteúdo. Pode ser uma publicação sua.">
					Registros que o Rito não conseguiu ler ({items.length})
				</CardTitle>
			</CardHeader>
			<ul className="divide-y">
				{items.map((problem) => (
					<li key={problem.id} className="space-y-3 py-4 first:pt-0 last:pb-0">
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
							<ConfirmAction
								trigger={
									<Button variant="outline">Já conferi no tribunal</Button>
								}
								title="Marcar como conferido?"
								description="O aviso some. Se for uma publicação sua, cadastre-a à mão antes, para o Rito criar o prazo."
								confirmLabel="Marcar como conferido"
								onConfirm={() => resolve.mutateAsync(problem.id)}
							/>
							<Link
								to="/publicacoes/nova"
								className={cn(buttonVariants({ variant: "outline" }))}
							>
								Cadastrar publicação
							</Link>
						</div>
					</li>
				))}
			</ul>
		</Card>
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
	const [state, number] = target.key.split(":");
	const status = STATUS[target.status];
	return (
		<li className="space-y-1 py-3 first:pt-0 last:pb-0">
			<div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
				<p className="font-medium tabular-nums">
					{target.kind === "oab" ? `OAB/${state} ${number ?? ""}` : "Processo "}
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
				{target.coveredThrough &&
					` Lido até ${formatCivilDate(target.coveredThrough)}.`}
			</p>
			{target.status !== "ok" && (
				<p>
					{target.failingSince &&
						`Com falha desde ${formatInstant(target.failingSince)}. `}
					{target.lastError && `${target.lastError} `}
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
			{source.detail && <p>{source.detail}</p>}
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
