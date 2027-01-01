import { Button } from "@rito/ui/components/button";
import { Notice } from "@rito/ui/components/notice";
import { useQuery } from "@tanstack/react-query";
import {
	describeFailedTasks,
	failedTasksQuery,
	useRetryFailedTasks,
} from "@/lib/failed-tasks.ts";
import { useMe } from "@/lib/session.ts";

/** Some quando não há falha. Não conseguir perguntar também é aviso: pode haver falha escondida. */
export function FailedTasksNotice() {
	const failed = useQuery(failedTasksQuery);
	const retry = useRetryFailedTasks();
	const { role } = useMe();
	if (failed.isError) {
		return (
			<Notice
				tone="warning"
				title="Não deu para saber se o Rito está funcionando por inteiro"
			>
				<Button
					variant="outline"
					pending={failed.isFetching}
					onClick={() => void failed.refetch()}
				>
					Conferir de novo
				</Button>
			</Notice>
		);
	}
	if (!failed.data || failed.data.length === 0) return null;
	return (
		<Notice tone="danger" title={`${describeFailedTasks(failed.data.length)}.`}>
			<p>Prazos ou avisos podem estar faltando.</p>
			{role === "owner" || role === "admin" ? (
				<Button
					variant="outline"
					pending={retry.isPending}
					onClick={() => retry.mutate()}
				>
					Tentar de novo
				</Button>
			) : (
				<p>Avise quem administra o escritório.</p>
			)}
		</Notice>
	);
}
