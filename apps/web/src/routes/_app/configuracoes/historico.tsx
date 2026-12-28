import { Button } from "@rito/ui/components/button";
import { Card, CardHeader, CardTitle } from "@rito/ui/components/card";
import { DateField } from "@rito/ui/components/date-field";
import { Field } from "@rito/ui/components/field";
import { Pagination } from "@rito/ui/components/pagination";
import { Select } from "@rito/ui/components/select";
import { EmptyState } from "@rito/ui/components/states";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { LockIcon } from "lucide-react";
import { z } from "zod";
import { AgentBadge } from "@/components/agent-badge.tsx";
import { QueryView } from "@/components/query-view.tsx";
import { formatInstant } from "@/lib/format.ts";
import { useMe } from "@/lib/session.ts";
import { useActorName } from "@/lib/use-actor-name.ts";
import {
	type AuditEntry,
	auditQuery,
	entityLink,
	MODULE,
	MODULES,
} from "./-audit.ts";
import { agentsQuery } from "./-queries.ts";

const search = z.object({
	quem: z.enum(["pessoas", "ia", "rito"]).optional().catch(undefined),
	area: z.string().optional().catch(undefined),
	de: z.iso.date().optional().catch(undefined),
	ate: z.iso.date().optional().catch(undefined),
	pagina: z.coerce.number().int().min(2).optional().catch(undefined),
});

export const Route = createFileRoute("/_app/configuracoes/historico")({
	head: () => ({ meta: [{ title: "Histórico · Rito" }] }),
	validateSearch: search,
	component: History,
});

const ALL = "todos";
const ACTORS = [
	{ value: ALL, label: "Todos" },
	{ value: "pessoas", label: "Pessoas" },
	{ value: "ia", label: "Agentes de IA" },
	{ value: "rito", label: "O próprio Rito" },
];
const ACTOR_KIND = { pessoas: "user", ia: "agent", rito: "system" } as const;

function History() {
	const { role } = useMe();
	return role === "owner" || role === "admin" ? (
		<Trail />
	) : (
		<EmptyState
			icon={LockIcon}
			title="Seu acesso não inclui o histórico"
			description="Só quem administra o escritório vê o que cada pessoa fez."
		/>
	);
}

function Trail() {
	const { quem, area, de, ate, pagina } = Route.useSearch();
	const navigate = Route.useNavigate();
	const entries = useQuery(
		auditQuery({
			page: pagina ?? 1,
			from: de,
			to: ate,
			module: area,
			actorKind: quem && ACTOR_KIND[quem],
		}),
	);
	const filter = (change: z.input<typeof search>) =>
		void navigate({
			search: (previous) => ({ ...previous, pagina: undefined, ...change }),
			replace: true,
		});
	const filtered = Boolean(quem || area || de || ate);
	return (
		<Card>
			<CardHeader>
				<CardTitle description="Tudo o que foi feito no Rito. Ninguém consegue alterar ou apagar este histórico.">
					Histórico
				</CardTitle>
			</CardHeader>
			<div className="grid gap-4 sm:grid-cols-2">
				<Field label="Quem fez">
					<Select
						options={ACTORS}
						value={quem ?? ALL}
						onValueChange={(value) =>
							filter({ quem: search.shape.quem.parse(value) })
						}
					/>
				</Field>
				<Field label="Assunto">
					<Select
						options={[{ value: ALL, label: "Todos" }, ...MODULES]}
						value={area ?? ALL}
						onValueChange={(value) =>
							filter({ area: value && value !== ALL ? value : undefined })
						}
					/>
				</Field>
				<Field label="De">
					<DateField
						value={de ?? ""}
						onValueChange={(value) => filter({ de: value || undefined })}
					/>
				</Field>
				<Field label="Até">
					<DateField
						value={ate ?? ""}
						{...(de ? { min: de } : {})}
						onValueChange={(value) => filter({ ate: value || undefined })}
					/>
				</Field>
			</div>
			{filtered && (
				<Button
					variant="outline"
					className="self-start"
					onClick={() => void navigate({ search: {} })}
				>
					Limpar filtros
				</Button>
			)}
			<QueryView query={entries}>
				{(data) =>
					data.items.length === 0 ? (
						<EmptyState
							title={filtered ? "Nada com esses filtros" : "Nada ainda"}
						/>
					) : (
						<div>
							<ul className="divide-y border-t">
								{data.items.map((entry) => (
									<Entry key={entry.id} entry={entry} />
								))}
							</ul>
							<Pagination
								{...data}
								onPageChange={(next) =>
									void navigate({
										search: (previous) => ({
											...previous,
											pagina: next > 1 ? next : undefined,
										}),
									})
								}
							/>
						</div>
					)
				}
			</QueryView>
		</Card>
	);
}

function Entry({ entry }: { entry: AuditEntry }) {
	const actorName = useActorName();
	const agents = useQuery(agentsQuery);
	const link = entityLink(entry);
	const { actorKind, actorUserId, agentClientId } = entry;
	const agent = agents.data?.find(({ clientId }) => clientId === agentClientId);
	return (
		<li className="flex items-center justify-between gap-x-4 py-3.5">
			<div className="min-w-0 flex-1">
				<p className="wrap-anywhere">{entry.summary}</p>
				<p className="text-muted-foreground flex flex-wrap items-center gap-x-3 text-sm">
					<span className="tabular-nums">
						{formatInstant(entry.occurredAt)}
					</span>
					<span>{MODULE[entry.module] ?? entry.module}</span>
					{actorKind === "agent" ? (
						<>
							<AgentBadge>{agent?.name ?? "Agente de IA"}</AgentBadge>
							<span>
								autorizado por{" "}
								{actorName("user", actorUserId).replace(/^Você$/, "você")}
							</span>
						</>
					) : (
						<span>{actorName(actorKind, actorUserId)}</span>
					)}
				</p>
			</div>
			{link && (
				<Link
					{...link}
					aria-label={`Abrir: ${entry.summary}`}
					className="text-primary focus-visible:ring-ring/50 flex min-h-11 items-center rounded-lg px-2 font-medium underline-offset-4 outline-none hover:underline focus-visible:ring-3"
				>
					Abrir
				</Link>
			)}
		</li>
	);
}
