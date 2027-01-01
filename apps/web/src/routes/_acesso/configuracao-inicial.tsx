import { Notice } from "@rito/ui/components/notice";
import { toast } from "@rito/ui/components/toast";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router";
import { z } from "zod";
import { revalidateLogic, useAppForm } from "@/components/form.tsx";
import { api, errorMessage, unwrap } from "@/lib/api.ts";
import { authCall, authClient } from "@/lib/auth.ts";
import { newPassword } from "@/lib/credentials.ts";
import { AccessHeader } from "./-components/access-header.tsx";

export const Route = createFileRoute("/_acesso/configuracao-inicial")({
	head: () => ({ meta: [{ title: "Criar a conta · Rito" }] }),
	async beforeLoad() {
		const { needed, needsToken } = await unwrap(api.GET("/identity/setup"));
		if (!needed) throw redirect({ to: "/entrar" });
		return { needsToken };
	},
	component: Setup,
});

const schema = z
	.object({
		setupToken: z.string().trim(),
		officeName: z.string().trim().min(2, "Digite o nome do escritório."),
		name: z.string().trim().min(2, "Digite seu nome."),
		email: z.email("Digite um e-mail completo."),
		password: newPassword,
		confirmation: z.string(),
	})
	.refine((value) => value.password === value.confirmation, {
		path: ["confirmation"],
		message: "As duas senhas estão diferentes.",
	});

function Setup() {
	const { needsToken } = Route.useRouteContext();
	const navigate = useNavigate();
	const queryClient = useQueryClient();
	const setup = useMutation({
		meta: { inlineError: true },
		async mutationFn({
			confirmation: _confirmation,
			setupToken,
			...account
		}: z.output<typeof schema>) {
			await unwrap(
				api.POST("/identity/setup", {
					body: { ...account, ...(setupToken && { setupToken }) },
				}),
			);
			return account;
		},
		async onSuccess({ email, password }) {
			queryClient.clear();
			// A conta já existe. Se o login automático falhar, é só entrar pela tela normal.
			const signedIn = await authCall(
				authClient.signIn.email({ email, password }),
			).then(
				() => true,
				() => false,
			);
			if (signedIn) {
				await navigate({
					to: "/verificacao-em-duas-etapas",
					search: { voltar: "/primeiros-passos" },
					replace: true,
				});
			} else {
				toast.success("Conta criada. Agora entre com sua senha.");
				await navigate({ to: "/entrar", replace: true });
			}
		},
	});
	const form = useAppForm({
		defaultValues: {
			setupToken: "",
			officeName: "",
			name: "",
			email: "",
			password: "",
			confirmation: "",
		},
		validationLogic: revalidateLogic(),
		validators: { onDynamic: schema },
		onSubmit: ({ value }) => setup.mutateAsync(schema.parse(value)),
	});

	return (
		<>
			<AccessHeader title="Criar sua conta">
				O Rito tem uma conta só, e é esta. Depois que ela existir, ninguém mais
				consegue se cadastrar. Em seguida vem a verificação em duas etapas:
				deixe o celular por perto.
			</AccessHeader>
			<form.AppForm>
				<form.Form>
					{setup.isError && (
						<Notice tone="danger">{errorMessage(setup.error)}</Notice>
					)}
					{needsToken && (
						<form.AppField name="setupToken">
							{(field) => (
								<field.PasswordField
									label="Código de instalação"
									hint="Quem instalou o Rito tem este código."
									autoComplete="off"
								/>
							)}
						</form.AppField>
					)}
					<form.AppField name="officeName">
						{(field) => (
							<field.TextField
								label="Nome do escritório"
								autoComplete="organization"
							/>
						)}
					</form.AppField>
					<form.AppField name="name">
						{(field) => (
							<field.TextField label="Seu nome" autoComplete="name" />
						)}
					</form.AppField>
					<form.AppField name="email">
						{(field) => (
							<field.TextField
								label="Seu e-mail"
								type="email"
								autoComplete="username"
							/>
						)}
					</form.AppField>
					<form.AppField name="password">
						{(field) => (
							<field.PasswordField
								label="Crie uma senha"
								hint="Pelo menos 12 caracteres. Uma frase curta funciona bem."
								autoComplete="new-password"
							/>
						)}
					</form.AppField>
					<form.AppField name="confirmation">
						{(field) => (
							<field.PasswordField
								label="Repita a senha"
								autoComplete="new-password"
							/>
						)}
					</form.AppField>
					<form.SubmitButton>Criar minha conta</form.SubmitButton>
				</form.Form>
			</form.AppForm>
		</>
	);
}
