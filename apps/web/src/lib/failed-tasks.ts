import { toast } from "@rito/ui/components/toast";
import {
	queryOptions,
	useMutation,
	useQueryClient,
} from "@tanstack/react-query";
import { api, unwrap } from "./api.ts";

/** Trabalhos internos que esgotaram as tentativas: um aviso não enviado, um prazo não calculado. */
export const failedTasksQuery = queryOptions({
	queryKey: ["system", "failed-tasks"],
	queryFn: ({ signal }) => unwrap(api.GET("/system/failed-tasks", { signal })),
	refetchInterval: 60_000,
});

export function useRetryFailedTasks() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: () => unwrap(api.POST("/system/failed-tasks/retry")),
		onSuccess: () => {
			toast.success(
				"O Rito está tentando de novo. Se falhar outra vez, o aviso volta.",
			);
		},
		onSettled: () =>
			queryClient.invalidateQueries({ queryKey: failedTasksQuery.queryKey }),
	});
}

export function describeFailedTasks(total: number): string {
	return total === 1
		? "O Rito não conseguiu concluir 1 tarefa interna"
		: `O Rito não conseguiu concluir ${total} tarefas internas`;
}
