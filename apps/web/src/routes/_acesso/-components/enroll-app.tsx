import { buttonVariants } from "@rito/ui/components/button";
import { CopyButton } from "@rito/ui/components/copy-button";
import { Notice } from "@rito/ui/components/notice";
import { cn } from "@rito/ui/lib/utils";
import { useMutation } from "@tanstack/react-query";
import { z } from "zod";
import { revalidateLogic, useAppForm } from "@/components/form.tsx";
import { QrCode } from "@/components/qr-code.tsx";
import { errorMessage } from "@/lib/api.ts";
import { authCall, authClient } from "@/lib/auth.ts";
import { appCode } from "@/lib/credentials.ts";
import { AccessHeader } from "./access-header.tsx";

export interface Enrollment {
	totpUri: string;
	backupCodes: string[];
}

export function EnrollApp({
	enrollment,
	onConfirmed,
}: {
	enrollment: Enrollment;
	onConfirmed: () => void;
}) {
	const secret = new URL(enrollment.totpUri).searchParams.get("secret") ?? "";
	const verify = useMutation({
		meta: { inlineError: true },
		mutationFn: (code: string) =>
			authCall(authClient.twoFactor.verifyTotp({ code })),
		onSuccess: onConfirmed,
	});
	const form = useAppForm({
		defaultValues: { code: "" },
		validationLogic: revalidateLogic(),
		validators: { onDynamic: z.object({ code: appCode }) },
		onSubmit: ({ value }) => verify.mutateAsync(value.code.replace(/\s/g, "")),
	});

	return (
		<>
			<AccessHeader title="Ligue o Rito ao aplicativo">
				No aplicativo de códigos, adicione uma conta e aponte a câmera para este
				desenho.
			</AccessHeader>
			<div className="mb-6 space-y-4">
				<div className="hidden space-y-2 pointer-coarse:block">
					<p>
						O aplicativo de códigos está neste mesmo aparelho? Então não precisa
						da câmera:
					</p>
					<a
						href={enrollment.totpUri}
						className={cn(buttonVariants({ variant: "outline" }), "w-full")}
					>
						Abrir no aplicativo de códigos
					</a>
					<p className="text-muted-foreground">
						Depois volte aqui e digite o código. Se nada abrir, copie a chave em
						“Não consigo ler o desenho”.
					</p>
				</div>
				<div className="flex justify-center">
					<QrCode
						value={enrollment.totpUri}
						label="Código QR para o aplicativo de códigos"
					/>
				</div>
				<details className="rounded-lg border">
					<summary className="focus-visible:ring-ring cursor-pointer rounded-lg px-4 py-3 font-medium outline-none focus-visible:ring-3">
						Não consigo ler o desenho
					</summary>
					<div className="space-y-3 px-4 pb-4">
						<p>
							No aplicativo, escolha digitar uma chave e use esta, do tipo
							baseada em tempo:
						</p>
						<p className="bg-muted rounded-lg p-3 font-mono break-all">
							{secret.match(/.{1,4}/g)?.join(" ")}
						</p>
						<CopyButton text={secret}>Copiar chave</CopyButton>
					</div>
				</details>
			</div>
			<form.AppForm>
				<form.Form>
					{verify.isError && (
						<Notice tone="danger">{errorMessage(verify.error)}</Notice>
					)}
					<form.AppField name="code">
						{(field) => (
							<field.TextField
								label="Digite o código que apareceu"
								hint="São 6 números. Se mudar enquanto digita, use o novo."
								inputMode="numeric"
								autoComplete="one-time-code"
								maxLength={7}
								className="[&_input]:text-xl [&_input]:tracking-widest [&_input]:tabular-nums"
							/>
						)}
					</form.AppField>
					<form.SubmitButton>Confirmar</form.SubmitButton>
				</form.Form>
			</form.AppForm>
		</>
	);
}
