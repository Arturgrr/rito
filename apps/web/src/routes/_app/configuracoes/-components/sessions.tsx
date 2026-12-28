import { Badge } from "@rito/ui/components/badge";
import { Button } from "@rito/ui/components/button";
import { Card, CardHeader, CardTitle } from "@rito/ui/components/card";
import { ConfirmAction } from "@rito/ui/components/confirm-action";
import { toast } from "@rito/ui/components/toast";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { QueryView } from "@/components/query-view.tsx";
import { authCall, authClient } from "@/lib/auth.ts";
import { formatInstant } from "@/lib/format.ts";
import { sessionsQuery } from "../-queries.ts";

export function Sessions() {
	const queryClient = useQueryClient();
	const sessions = useQuery(sessionsQuery);
	const refresh = () =>
		queryClient.invalidateQueries({ queryKey: sessionsQuery.queryKey });
	const revoke = useMutation({
		mutationFn: (token: string) =>
			authCall(authClient.revokeSession({ token })),
		async onSuccess() {
			await refresh();
			toast.success("Aparelho desconectado.");
		},
	});
	const revokeOthers = useMutation({
		mutationFn: () => authCall(authClient.revokeOtherSessions()),
		async onSuccess() {
			await refresh();
			toast.success("Os outros aparelhos foram desconectados.");
		},
	});

	return (
		<Card>
			<CardHeader>
				<CardTitle description="Não reconhece algum? Desconecte e troque a senha.">
					Aparelhos conectados
				</CardTitle>
				{(sessions.data?.length ?? 0) > 2 && (
					<ConfirmAction
						trigger={<Button variant="outline">Desconectar os outros</Button>}
						title="Desconectar todos os outros aparelhos?"
						description="Só este continua conectado. Os outros vão precisar entrar de novo."
						confirmLabel="Desconectar"
						onConfirm={() => revokeOthers.mutateAsync()}
					/>
				)}
			</CardHeader>
			<QueryView query={sessions}>
				{(items) => (
					<ul className="divide-y">
						{items.map((session) => (
							<li
								key={session.token}
								className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
							>
								<div>
									<p className="flex flex-wrap items-center gap-2">
										{session.device}
										{session.current && (
											<Badge tone="success">Este aparelho</Badge>
										)}
									</p>
									<p className="text-muted-foreground text-sm">
										Usado em {formatInstant(session.lastUsedAt)}
									</p>
								</div>
								{!session.current && (
									<ConfirmAction
										trigger={
											<Button
												variant="outline"
												size="sm"
												aria-label={`Desconectar ${session.device}`}
											>
												Desconectar
											</Button>
										}
										title={`Desconectar ${session.device}?`}
										description="Quem estiver usando esse aparelho vai precisar entrar de novo."
										confirmLabel="Desconectar"
										onConfirm={() => revoke.mutateAsync(session.token)}
									/>
								)}
							</li>
						))}
					</ul>
				)}
			</QueryView>
		</Card>
	);
}
