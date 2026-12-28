import { Badge } from "@rito/ui/components/badge";
import { Button } from "@rito/ui/components/button";
import { Card, CardHeader, CardTitle } from "@rito/ui/components/card";
import { ConfirmAction } from "@rito/ui/components/confirm-action";
import { Notice } from "@rito/ui/components/notice";
import { toast } from "@rito/ui/components/toast";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { QueryView } from "@/components/query-view.tsx";
import { ApiError, errorMessage } from "@/lib/api.ts";
import {
	disablePush,
	enablePush,
	type PushState,
	pushStateQuery,
} from "@/lib/push.ts";
import { useMe } from "@/lib/session.ts";

export function PushDevice() {
	const { user } = useMe();
	const queryClient = useQueryClient();
	const { queryKey } = pushStateQuery(user.id);
	const state = useQuery(pushStateQuery(user.id));
	const refresh = () => queryClient.invalidateQueries({ queryKey });
	const enable = useMutation({
		meta: { inlineError: true },
		mutationFn: () => enablePush(user.id),
		onSuccess: (next) => {
			if (next === "on") toast.success("Avisos ativados neste aparelho.");
		},
		onSettled: refresh,
	});
	const disable = useMutation({
		mutationFn: disablePush,
		onSuccess: () => {
			toast.success("Avisos desativados neste aparelho.");
		},
		onSettled: refresh,
	});
	return (
		<Card>
			<CardHeader>
				<CardTitle description="O aviso aparece na tela mesmo com o Rito fechado. Ele mostra só o tipo e a data, nunca o nome do cliente ou o número do processo.">
					Avisos neste aparelho
				</CardTitle>
				{state.data === "on" && <Badge tone="success">Ativados</Badge>}
			</CardHeader>
			<QueryView query={state}>
				{(current) =>
					current === "on" ? (
						<ConfirmAction
							trigger={
								<Button variant="outline" className="self-start">
									Desativar neste aparelho
								</Button>
							}
							title="Desativar os avisos neste aparelho?"
							description="Aviso de prazo deixa de aparecer aqui. Outros aparelhos e o e-mail continuam como estão."
							confirmLabel="Desativar"
							onConfirm={() => disable.mutateAsync()}
						/>
					) : current === "off" ? (
						<>
							{enable.isError && (
								<Notice tone="danger" title="Não foi possível ativar">
									{enable.error instanceof ApiError
										? errorMessage(enable.error)
										: "O navegador não conseguiu se inscrever para receber avisos. Confira sua internet e tente de novo."}
								</Notice>
							)}
							{enable.data === "off" && (
								<Notice tone="warning">
									O navegador perguntou e a permissão não foi dada. Tente de
									novo e escolha “Permitir”.
								</Notice>
							)}
							<p>Ao ativar, o navegador vai pedir sua permissão.</p>
							<Button
								className="self-start"
								pending={enable.isPending}
								onClick={() => enable.mutate()}
							>
								Ativar neste aparelho
							</Button>
						</>
					) : (
						<Notice tone={current === "needs-install" ? "info" : "warning"}>
							{OBSTACLE[current]}
						</Notice>
					)
				}
			</QueryView>
		</Card>
	);
}

const OBSTACLE: Record<Exclude<PushState, "on" | "off">, ReactNode> = {
	"not-configured":
		"O servidor do Rito ainda não foi configurado para este tipo de aviso. Quem instalou o Rito precisa fazer isso.",
	unsupported:
		"Este navegador não recebe avisos. Tente pelo Chrome, Edge, Firefox ou Safari atualizado.",
	denied:
		"Os avisos do Rito estão bloqueados neste navegador. Abra as permissões do site, ao lado do endereço, permita as notificações e recarregue a página.",
	"needs-install": (
		<>
			<p>No iPhone e no iPad, primeiro coloque o Rito na Tela de Início:</p>
			<ol className="list-decimal space-y-1 pl-5">
				<li>Abra o Rito no Safari e toque em Compartilhar.</li>
				<li>Toque em “Adicionar à Tela de Início”.</li>
				<li>Abra o Rito pelo ícone novo e volte a esta tela.</li>
			</ol>
		</>
	),
};
