import { Notice } from "@rito/ui/components/notice";
import { useMutation } from "@tanstack/react-query";
import { z } from "zod";
import { revalidateLogic, useAppForm } from "@/components/form.tsx";
import { ApiError, errorMessage } from "@/lib/api.ts";
import { authCall, authClient } from "@/lib/auth.ts";
import { AccessHeader } from "./access-header.tsx";
import type { Enrollment } from "./enroll-app.tsx";

const schema = z.object({ password: z.string().min(1, "Digite sua senha.") });

export function EnrollPassword({
	onStart,
}: {
	onStart: (enrollment: Enrollment) => void;
}) {
	const start = useMutation({
		meta: { inlineError: true },
		async mutationFn(value: z.output<typeof schema>): Promise<Enrollment> {
			const result = await authCall(authClient.twoFactor.enable(value));
			if (result.method !== "totp") {
				throw new ApiError({
					code: "unexpected",
					message: "Não foi possível começar. Tente de novo.",
					status: 0,
				});
			}
			return { totpUri: result.totpURI, backupCodes: result.backupCodes };
		},
		onSuccess: onStart,
	});
	const form = useAppForm({
		defaultValues: { password: "" },
		validationLogic: revalidateLogic(),
		validators: { onDynamic: schema },
		onSubmit: ({ value }) => start.mutateAsync(value),
	});

	return (
		<>
			<AccessHeader title="Proteja sua conta">
				<p>
					Além da senha, o Rito pede um código que muda a cada 30 segundos no
					seu celular. Assim, só a senha não basta para ver dados dos seus
					clientes.
				</p>
				<p className="mt-3">
					Tenha o celular em mãos, com um aplicativo de códigos instalado, como
					Google Authenticator ou Microsoft Authenticator. Ao terminar, os
					outros aparelhos conectados saem da conta.
				</p>
			</AccessHeader>
			<form.AppForm>
				<form.Form>
					{start.isError && (
						<Notice tone="danger">{errorMessage(start.error)}</Notice>
					)}
					<form.AppField name="password">
						{(field) => (
							<field.PasswordField
								label="Confirme sua senha"
								autoComplete="current-password"
								autoFocus
							/>
						)}
					</form.AppField>
					<form.SubmitButton>Continuar</form.SubmitButton>
				</form.Form>
			</form.AppForm>
		</>
	);
}
