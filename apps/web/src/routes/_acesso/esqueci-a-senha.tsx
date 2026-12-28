import { buttonVariants } from "@rito/ui/components/button";
import { Notice } from "@rito/ui/components/notice";
import { useMutation } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { z } from "zod";
import { revalidateLogic, useAppForm } from "@/components/form.tsx";
import { errorMessage } from "@/lib/api.ts";
import { authCall, authClient } from "@/lib/auth.ts";
import { AccessHeader } from "./-components/access-header.tsx";

export const Route = createFileRoute("/_acesso/esqueci-a-senha")({
	head: () => ({ meta: [{ title: "Esqueci a senha · Rito" }] }),
	component: ForgotPassword,
});

const schema = z.object({ email: z.email("Digite seu e-mail completo.") });

function ForgotPassword() {
	const request = useMutation({
		meta: { inlineError: true },
		mutationFn: ({ email }: z.output<typeof schema>) =>
			authCall(
				authClient.requestPasswordReset({
					email,
					redirectTo: "/redefinir-senha",
				}),
			),
	});
	const form = useAppForm({
		defaultValues: { email: "" },
		validationLogic: revalidateLogic(),
		validators: { onDynamic: schema },
		onSubmit: ({ value }) => request.mutateAsync(value),
	});

	if (request.isSuccess) {
		return (
			<>
				<AccessHeader title="Confira seu e-mail" />
				<div className="space-y-4">
					<p>
						Se <strong>{request.variables.email}</strong> for o e-mail da sua
						conta, você vai receber um link para criar outra senha. Ele vale por
						30 minutos.
					</p>
					<p className="text-muted-foreground">
						Não chegou? Olhe a caixa de spam. Se o envio de e-mails do Rito não
						estiver configurado, fale com quem fez a instalação.
					</p>
					<Link
						to="/entrar"
						className={buttonVariants({
							variant: "outline",
							className: "w-full",
						})}
					>
						Voltar para a entrada
					</Link>
				</div>
			</>
		);
	}

	return (
		<>
			<AccessHeader title="Esqueci a senha">
				Digite o e-mail da sua conta para receber um link e criar outra senha.
			</AccessHeader>
			<form.AppForm>
				<form.Form>
					{request.isError && (
						<Notice tone="danger">{errorMessage(request.error)}</Notice>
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
					<form.SubmitButton>Enviar o link</form.SubmitButton>
					<Link
						to="/entrar"
						className="text-primary self-center rounded-sm py-1 underline underline-offset-4"
					>
						Voltar para a entrada
					</Link>
				</form.Form>
			</form.AppForm>
		</>
	);
}
