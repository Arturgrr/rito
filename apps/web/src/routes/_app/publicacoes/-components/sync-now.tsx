import { Button } from "@rito/ui/components/button";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { api, unwrap } from "@/lib/api.ts";
import { syncQuery } from "../-queries.ts";

const POLL_MS = 5_000;
const POLL_FOR_MS = 3 * 60_000;

/** A API só põe o pedido na fila; o resultado aparece quando a situação das consultas mudar. */
export function SyncNow() {
	const queryClient = useQueryClient();
	const [waiting, setWaiting] = useState(false);
	useQuery({ ...syncQuery, enabled: waiting, refetchInterval: POLL_MS });
	useEffect(() => {
		if (!waiting) return;
		const timer = setTimeout(() => setWaiting(false), POLL_FOR_MS);
		return () => clearTimeout(timer);
	}, [waiting]);
	const request = useMutation({
		mutationFn: () => unwrap(api.POST("/courts/sync")),
		async onSuccess() {
			setWaiting(true);
			await queryClient.invalidateQueries({ queryKey: syncQuery.queryKey });
		},
	});
	return (
		<div className="flex flex-wrap items-center gap-3">
			<Button
				variant="outline"
				pending={request.isPending}
				disabled={waiting}
				onClick={() => request.mutate()}
			>
				Consultar agora
			</Button>
			<p role="status" className="empty:hidden">
				{waiting &&
					"Consulta pedida. Pode levar alguns minutos; o resultado aparece aqui."}
			</p>
		</div>
	);
}
