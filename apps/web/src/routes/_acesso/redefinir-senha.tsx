import { buttonVariants } from "@rito/ui/components/button";
import { Notice } from "@rito/ui/components/notice";
import { toast } from "@rito/ui/components/toast";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { z } from "zod";
import { revalidateLogic, useAppForm } from "@/components/form.tsx";
import { errorMessage } from "@/lib/api.ts";
import { authCall, authClient } from "@/lib/auth.ts";
import { newPassword } from "@/lib/credentials.ts";
import { AccessHeader } from "./-components/access-header.tsx";

export const Route = createFileRoute("/_acesso/redefinir-senha")({
	/** O link do e-mail passa pela API, que devolve `token` ou `error`. */
	validateSearch: (search): { token?: string } =>
		typeof search.token === "string" ? { token: search.token } : {},
	head: () => ({ meta: [{ title: "Criar outra senha · Rito" }] }),
	component: ResetPassword,
});

const schema = z
	.object({ password: newPassword, confirmation: z.string() })
	.refine((value) => value.password === value.confirmation, {
		path: ["confirmation"],
		message: "As duas senhas estão diferentes.",
	});

function ResetPassword() {
	const { token } = Route.useSearch();
	const navigate = useNavigate();
	const queryClient = useQueryClient();
	const reset = useMutation({
		meta: { inlineError: true },
		mutationFn: (input: { token: string; newPassword: string }) =>
			authCall(authClient.resetPassword(input)),
		async onSuccess() {
			queryClient.clear();
			toast.success("Senha alterada. Entre com a senha nova.");
			await navigate({ to: "/entrar", replace: true });
		},
	});
	const form = useAppForm({
		defaultValues: { password: "", confirmation: "" },
		validationLogic: revalidateLogic(),
		validators: { onDynamic: schema },
		onSubmit: ({ value }) =>
			reset.mutateAsync({ token: token ?? "", newPassword: value.password }),
	});

	if (!token) {
		return (
			<>
				<AccessHeader title="Este link não vale mais">
					O link venceu ou já foi usado. Peça outro para continuar.
				</AccessHeader>
				<Link
					to="/esqueci-a-senha"
					className={buttonVariants({ className: "w-full" })}
				>
					Pedir outro link
				</Link>
			</>
		);
	}

	return (
		<>
			<AccessHeader title="Criar outra senha">
				Por segurança, todos os aparelhos conectados vão precisar entrar de
				novo.
			</AccessHeader>
			<form.AppForm>
				<form.Form>
					{reset.isError && (
						<Notice tone="danger">
							<p>{errorMessage(reset.error)}</p>
							<Link to="/esqueci-a-senha" className="underline">
								Pedir outro link
							</Link>
						</Notice>
					)}
					<form.AppField name="password">
						{(field) => (
							<field.PasswordField
								label="Senha nova"
								hint="Pelo menos 12 caracteres. Uma frase curta funciona bem."
								autoComplete="new-password"
								autoFocus
							/>
						)}
					</form.AppField>
					<form.AppField name="confirmation">
						{(field) => (
							<field.PasswordField
								label="Repita a senha nova"
								autoComplete="new-password"
							/>
						)}
					</form.AppField>
					<form.SubmitButton>Salvar a senha nova</form.SubmitButton>
				</form.Form>
			</form.AppForm>
		</>
	);
}
