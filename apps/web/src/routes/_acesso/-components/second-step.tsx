import { Button } from "@rito/ui/components/button";
import { Notice } from "@rito/ui/components/notice";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { z } from "zod";
import { revalidateLogic, useAppForm } from "@/components/form.tsx";
import { ApiError, errorMessage } from "@/lib/api.ts";
import { authCall, authClient, RESTART_SIGN_IN } from "@/lib/auth.ts";
import { appCode } from "@/lib/credentials.ts";
import { AccessHeader } from "./access-header.tsx";

export function SecondStep({
	agentQuery,
	onRestart,
	onDone,
}: {
	agentQuery: string | undefined;
	onRestart: () => void;
	onDone: (result: unknown) => Promise<void>;
}) {
	const [method, setMethod] = useState<"app" | "backup">("app");
	const usingApp = method === "app";
	const verify = useMutation({
		meta: { inlineError: true },
		async mutationFn(value: { code: string; trustDevice: boolean }) {
			const options = agentQuery ? { body: { oauth_query: agentQuery } } : {};
			return usingApp
				? await authCall(authClient.twoFactor.verifyTotp(value, options))
				: await authCall(authClient.twoFactor.verifyBackupCode(value, options));
		},
		onSuccess: onDone,
	});
	const form = useAppForm({
		defaultValues: { code: "", trustDevice: false },
		validationLogic: revalidateLogic(),
		validators: {
			onDynamic: z.object({
				code: usingApp
					? appCode
					: z.string().trim().min(1, "Digite um código reserva."),
				trustDevice: z.boolean(),
			}),
		},
		onSubmit: ({ value }) =>
			verify.mutateAsync({ ...value, code: value.code.replace(/\s/g, "") }),
	});
	const mustRestart =
		verify.error instanceof ApiError && RESTART_SIGN_IN.has(verify.error.code);

	return (
		<>
			<AccessHeader title="Confirme que é você">
				{usingApp
					? "Abra o aplicativo de códigos no seu celular e digite os 6 números que aparecem para o Rito."
					: "Digite um dos códigos reserva que você guardou. Cada um vale uma vez só."}
			</AccessHeader>
			<form.AppForm>
				<form.Form>
					{verify.isError && (
						<Notice tone="danger">{errorMessage(verify.error)}</Notice>
					)}
					{mustRestart ? (
						<Button onClick={onRestart}>Entrar de novo</Button>
					) : (
						<>
							<form.AppField key={method} name="code">
								{(field) =>
									usingApp ? (
										<field.TextField
											label="Código do aplicativo"
											inputMode="numeric"
											autoComplete="one-time-code"
											maxLength={7}
											autoFocus
											className="[&_input]:text-xl [&_input]:tracking-widest [&_input]:tabular-nums"
										/>
									) : (
										<field.TextField
											label="Código reserva"
											autoComplete="off"
											autoCapitalize="none"
											spellCheck={false}
											autoFocus
											className="[&_input]:font-mono"
										/>
									)
								}
							</form.AppField>
							<form.AppField name="trustDevice">
								{(field) => (
									<field.CheckboxField label="Não pedir código neste aparelho por 30 dias. Marque só se o aparelho for seu." />
								)}
							</form.AppField>
							<form.SubmitButton>Confirmar</form.SubmitButton>
							<Button
								variant="link"
								size="inline"
								className="self-center py-1"
								onClick={() => {
									verify.reset();
									form.reset();
									setMethod(usingApp ? "backup" : "app");
								}}
							>
								{usingApp
									? "Estou sem o celular"
									: "Usar o código do aplicativo"}
							</Button>
						</>
					)}
				</form.Form>
			</form.AppForm>
		</>
	);
}
