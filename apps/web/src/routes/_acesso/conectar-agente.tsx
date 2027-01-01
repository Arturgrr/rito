import { Button } from "@rito/ui/components/button";
import { Notice } from "@rito/ui/components/notice";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
	createFileRoute,
	redirect,
	useRouterState,
} from "@tanstack/react-router";
import { CheckIcon } from "lucide-react";
import { z } from "zod";
import { AgentLimits } from "@/components/agent-limits.tsx";
import { QueryView } from "@/components/query-view.tsx";
import { describeScopes } from "@/lib/agent-scopes.ts";
import { ApiError, errorMessage } from "@/lib/api.ts";
import { agentRedirectOf, authCall, authClient } from "@/lib/auth.ts";
import {
	type AgentRequest,
	followAgentRedirect,
	readAgentRequest,
} from "@/lib/oauth.ts";
import { meQuery } from "@/lib/session.ts";
import { AccessHeader } from "./-components/access-header.tsx";

/** Autorização de um agente de IA. O Better Auth traz a pessoa aqui com o pedido assinado. */
export const Route = createFileRoute("/_acesso/conectar-agente")({
	head: () => ({ meta: [{ title: "Conectar agente de IA · Rito" }] }),
	async beforeLoad({ context: { queryClient }, location }) {
		const me = await queryClient
			.ensureQueryData(meQuery)
			.catch((error: unknown) => {
				if (error instanceof ApiError && error.status === 401) {
					// A consulta assinada vai junto: é ela que faz o login voltar para cá.
					throw redirect({ href: `/entrar${location.searchStr}` });
				}
				throw error;
			});
		if (!me.twoFactorEnabled) {
			throw redirect({
				to: "/verificacao-em-duas-etapas",
				search: { voltar: location.href },
			});
		}
		return { me };
	},
	component: ConnectAgent,
});

const clientView = z.object({
	client_name: z.string().nullish(),
	client_uri: z.string().nullish(),
});

function ConnectAgent() {
	const search = useRouterState({
		select: (state) => state.location.searchStr,
	});
	const request = readAgentRequest(search);
	if (!request) {
		return (
			<AccessHeader title="Nenhum pedido de conexão">
				Para conectar um agente de IA, comece pelo próprio aplicativo, como o
				ChatGPT. Ele traz você de volta para cá.
			</AccessHeader>
		);
	}
	return <Consent request={request} />;
}

/** Programas instalados recebem o acesso por um endereço da própria máquina. */
function describeHost(host: string): string {
	return /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host)
		? "um programa neste computador"
		: host;
}

function Consent({ request }: { request: AgentRequest }) {
	const { me } = Route.useRouteContext();
	const client = useQuery({
		queryKey: ["agent-client", request.clientId],
		queryFn: async () =>
			clientView.parse(
				await authCall(
					authClient.$fetch("/oauth2/public-client", {
						query: { client_id: request.clientId },
					}),
				),
			),
	});
	const answer = useMutation({
		meta: { inlineError: true },
		async mutationFn(accept: boolean) {
			const result = await authCall(
				authClient.$fetch("/oauth2/consent", {
					method: "POST",
					body: { accept, oauth_query: request.query },
				}),
			);
			const next = agentRedirectOf(result);
			if (!next) throw new Error("consent answer without redirect");
			followAgentRedirect(next);
		},
	});
	const finished = answer.isPending || answer.isSuccess;

	return (
		<QueryView query={client}>
			{({ client_name: name }) => (
				<>
					<AccessHeader title={`Conectar ${name || "este agente"} ao Rito?`}>
						<p>
							Conta:{" "}
							<strong className="text-foreground">{me.user.email}</strong>
						</p>
						<p>
							O acesso será entregue a{" "}
							<strong className="text-foreground wrap-anywhere">
								{describeHost(request.redirectHost)}
							</strong>
						</p>
					</AccessHeader>
					<div className="space-y-6">
						<section className="space-y-3">
							<h2 className="text-lg font-semibold">Ele vai poder</h2>
							<ul className="space-y-2">
								{describeScopes(request.scopes).map((text) => (
									<li key={text} className="flex gap-2.5">
										<CheckIcon
											aria-hidden
											className="text-success mt-0.5 size-5 shrink-0"
										/>
										{text}
									</li>
								))}
							</ul>
						</section>
						<section className="space-y-3">
							<h2 className="text-lg font-semibold">Ele nunca vai poder</h2>
							<AgentLimits />
						</section>
						<Notice tone="warning">
							Só autorize se foi você quem começou esta conexão agora. O que o
							agente ler passa a ser tratado também pela empresa dona dele.
						</Notice>
						{answer.isError && (
							<Notice tone="danger">{errorMessage(answer.error)}</Notice>
						)}
						<div className="flex flex-col gap-3 sm:flex-row-reverse">
							<Button
								className="sm:flex-1"
								pending={finished && answer.variables === true}
								disabled={finished}
								onClick={() => answer.mutate(true)}
							>
								Autorizar
							</Button>
							<Button
								variant="outline"
								className="sm:flex-1"
								pending={finished && answer.variables === false}
								disabled={finished}
								onClick={() => answer.mutate(false)}
							>
								Não autorizar
							</Button>
						</div>
					</div>
				</>
			)}
		</QueryView>
	);
}
