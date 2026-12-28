import { Button } from "@rito/ui/components/button";
import { Card, CardHeader, CardTitle } from "@rito/ui/components/card";
import { ConfirmAction } from "@rito/ui/components/confirm-action";
import { EmptyState } from "@rito/ui/components/states";
import { toast } from "@rito/ui/components/toast";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { QueryView } from "@/components/query-view.tsx";
import { api, unwrap } from "@/lib/api.ts";
import { useMe } from "@/lib/session.ts";
import { AddOab } from "./-components/add-oab.tsx";
import { oabsQuery } from "./-queries.ts";

export const Route = createFileRoute("/_app/configuracoes/oabs")({
	head: () => ({ meta: [{ title: "OABs monitoradas · Rito" }] }),
	component: Oabs,
});

function Oabs() {
	const queryClient = useQueryClient();
	const oabs = useQuery(oabsQuery);
	const { role } = useMe();
	const canEdit = role === "owner" || role === "admin";
	const remove = useMutation({
		mutationFn: (id: string) =>
			unwrap(
				api.DELETE("/identity/oab-registrations/{id}", {
					params: { path: { id } },
				}),
			),
		async onSuccess() {
			await queryClient.invalidateQueries({ queryKey: oabsQuery.queryKey });
			toast.success("OAB removida do monitoramento.");
		},
	});

	return (
		<Card>
			<CardHeader>
				<CardTitle description="O Rito procura no Diário de Justiça Eletrônico Nacional (DJEN) as publicações destas inscrições.">
					OABs monitoradas
				</CardTitle>
				{canEdit && <AddOab />}
			</CardHeader>
			<QueryView query={oabs}>
				{(items) =>
					items.length === 0 ? (
						<EmptyState
							title="Nenhuma OAB cadastrada"
							description="Sem uma OAB, o Rito não tem como buscar suas publicações."
						/>
					) : (
						<ul className="divide-y">
							{items.map((oab) => (
								<li
									key={oab.id}
									className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
								>
									<div>
										<p className="font-medium">
											OAB/{oab.state} {oab.number}
										</p>
										<p className="text-muted-foreground">{oab.lawyerName}</p>
									</div>
									{canEdit && (
										<ConfirmAction
											trigger={
												<Button
													variant="outline"
													size="sm"
													aria-label={`Remover OAB/${oab.state} ${oab.number}`}
												>
													Remover
												</Button>
											}
											title={`Parar de monitorar a OAB/${oab.state} ${oab.number}?`}
											description="O Rito deixa de buscar publicações novas desta inscrição. Um prazo pode passar sem aviso."
											confirmLabel="Parar de monitorar"
											destructive
											onConfirm={() => remove.mutateAsync(oab.id)}
										/>
									)}
								</li>
							))}
						</ul>
					)
				}
			</QueryView>
		</Card>
	);
}
