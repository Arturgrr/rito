import { useQueryClient } from "@tanstack/react-query";
import { createFileRoute, redirect, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { api, unwrap } from "@/lib/api.ts";
import { agentRedirectOf } from "@/lib/auth.ts";
import { followAgentRedirect, readAgentRequest } from "@/lib/oauth.ts";
import { safeReturnPath } from "@/lib/return-path.ts";
import { meQuery } from "@/lib/session.ts";
import { PasswordStep } from "./-components/password-step.tsx";
import { SecondStep } from "./-components/second-step.tsx";

export const Route = createFileRoute("/_acesso/entrar")({
	validateSearch: (search): { voltar?: string } =>
		typeof search.voltar === "string" ? { voltar: search.voltar } : {},
	head: () => ({ meta: [{ title: "Entrar · Rito" }] }),
	async beforeLoad({ context: { queryClient }, search, location }) {
		const { needed } = await unwrap(api.GET("/identity/setup"));
		if (needed) throw redirect({ to: "/configuracao-inicial" });
		// O agente pode exigir um login novo; então nem confere se já há sessão.
		if (readAgentRequest(location.searchStr)) return;
		const connected = await queryClient.fetchQuery(meQuery).then(
			() => true,
			() => false,
		);
		if (connected) {
			throw redirect({ href: safeReturnPath(search.voltar), replace: true });
		}
	},
	component: SignIn,
});

function SignIn() {
	const [step, setStep] = useState<"password" | "second">("password");
	const { voltar } = Route.useSearch();
	const router = useRouter();
	const queryClient = useQueryClient();
	const agentQuery = readAgentRequest(router.state.location.searchStr)?.query;

	async function finish(result: unknown) {
		queryClient.clear();
		const next = agentRedirectOf(result);
		if (next) followAgentRedirect(next);
		else {
			await router.navigate({ href: safeReturnPath(voltar), replace: true });
		}
	}

	return step === "password" ? (
		<PasswordStep
			agentQuery={agentQuery}
			onSecondStep={() => setStep("second")}
			onDone={finish}
		/>
	) : (
		<SecondStep
			agentQuery={agentQuery}
			onRestart={() => setStep("password")}
			onDone={finish}
		/>
	);
}
