import { Card, CardHeader, CardTitle } from "@rito/ui/components/card";
import { EmptyState } from "@rito/ui/components/states";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { LockIcon } from "lucide-react";
import { FailedTasksNotice } from "@/components/failed-tasks-notice.tsx";
import { failedTasksQuery } from "@/lib/failed-tasks.ts";
import { formatInstant } from "@/lib/format.ts";
import { useMe } from "@/lib/session.ts";

/** Módulos do servidor, do jeito que a pessoa conhece. */
const MODULE: Record<string, string> = {
	docket: "Publicações, prazos e agenda",
	cases: "Clientes e casos",
	documents: "Documentos",
	finance: "Financeiro",
	notifications: "Avisos",
	identity: "Acesso ao Rito",
};

export const Route = createFileRoute("/_app/configuracoes/sistema")({
	head: () => ({ meta: [{ title: "Funcionamento · Rito" }] }),
	component: System,
});

function System() {
	const { role } = useMe();
	return role === "owner" || role === "admin" ? (
		<FailedTasks />
	) : (
		<EmptyState
			icon={LockIcon}
			title="Seu acesso não inclui esta parte"
			description="Só quem administra o escritório confere o funcionamento do Rito."
		/>
	);
}

function FailedTasks() {
	const failed = useQuery(failedTasksQuery);
	return (
		<Card>
			<CardHeader>
				<CardTitle description="Trabalhos que o Rito faz sozinho, como calcular prazo e mandar aviso.">
					Tarefas internas
				</CardTitle>
			</CardHeader>
			<FailedTasksNotice />
			{failed.isPending && <p role="status">Conferindo…</p>}
			{!failed.isError && failed.data?.length === 0 && (
				<p>Nenhuma falha. Tudo o que o Rito faz sozinho foi concluído.</p>
			)}
			{failed.data && failed.data.length > 0 && (
				<ul className="divide-y">
					{failed.data.map((item) => (
						<li key={item.id} className="py-3 first:pt-0 last:pb-0">
							<p className="font-medium">
								{MODULE[item.module] ?? item.module}
							</p>
							<p className="text-muted-foreground">
								Falhou em {formatInstant(item.failedAt)}. Código para o suporte:{" "}
								{item.task}
							</p>
						</li>
					))}
				</ul>
			)}
		</Card>
	);
}
