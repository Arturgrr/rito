import { Notice } from "@rito/ui/components/notice";
import { useMutation } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { z } from "zod";
import { revalidateLogic, useAppForm } from "@/components/form.tsx";
import { errorMessage } from "@/lib/api.ts";
import { authCall, authClient } from "@/lib/auth.ts";
import { AccessHeader } from "./access-header.tsx";

const schema = z.object({
	email: z.email("Digite seu e-mail completo."),
	password: z.string().min(1, "Digite sua senha."),
});

export function PasswordStep({
	agentQuery,
	onSecondStep,
	onDone,
}: {
	agentQuery: string | undefined;
	onSecondStep: () => void;
	onDone: (result: unknown) => Promise<void>;
}) {
	const signIn = useMutation({
		meta: { inlineError: true },
		mutationFn: (value: z.output<typeof schema>) =>
			authCall(
				authClient.signIn.email(
					value,
					agentQuery ? { body: { oauth_query: agentQuery } } : {},
				),
			),
		async onSuccess(result) {
			if ("twoFactorRedirect" in result) onSecondStep();
			else await onDone(result);
		},
	});
	const form = useAppForm({
		defaultValues: { email: "", password: "" },
		validationLogic: revalidateLogic(),
		validators: { onDynamic: schema },
		onSubmit: ({ value }) => signIn.mutateAsync(value),
	});

	return (
		<>
			<AccessHeader title="Entrar no Rito">
				{agentQuery && "Entre para continuar a conexão com o agente de IA."}
			</AccessHeader>
			<form.AppForm>
				<form.Form>
					{signIn.isError && (
						<Notice tone="danger">{errorMessage(signIn.error)}</Notice>
					)}
					<form.AppField name="email">
						{(field) => (
							<field.TextField
								label="E-mail"
								type="email"
								autoComplete="username"
								autoFocus
							/>
						)}
					</form.AppField>
					<form.AppField name="password">
						{(field) => (
							<field.PasswordField
								label="Senha"
								autoComplete="current-password"
							/>
						)}
					</form.AppField>
					<form.SubmitButton>Entrar</form.SubmitButton>
					<Link
						to="/esqueci-a-senha"
						className="text-primary self-center rounded-sm py-1 underline underline-offset-4"
					>
						Esqueci a senha
					</Link>
				</form.Form>
			</form.AppForm>
		</>
	);
}
