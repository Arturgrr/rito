import { Button } from "@rito/ui/components/button";
import {
	Dialog,
	DialogClose,
	DialogContent,
	DialogFooter,
	DialogTrigger,
} from "@rito/ui/components/dialog";
import { Notice } from "@rito/ui/components/notice";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { z } from "zod";
import { BackupCodes } from "@/components/backup-codes.tsx";
import { revalidateLogic, useAppForm } from "@/components/form.tsx";
import { errorMessage } from "@/lib/api.ts";
import { authCall, authClient } from "@/lib/auth.ts";

const schema = z.object({ password: z.string().min(1, "Digite sua senha.") });

export function RenewBackupCodes() {
	const [codes, setCodes] = useState<string[] | null>(null);
	return (
		<Dialog
			// Um clique fora não pode esconder códigos que só aparecem uma vez.
			disablePointerDismissal={codes !== null}
			onOpenChangeComplete={(open) => {
				if (!open) setCodes(null);
			}}
		>
			<DialogTrigger
				render={<Button variant="outline">Gerar novos códigos</Button>}
			/>
			<DialogContent
				title={codes ? "Seus novos códigos reserva" : "Gerar novos códigos"}
				description={
					codes
						? undefined
						: "Os códigos que você guardou antes deixam de funcionar."
				}
			>
				{codes ? (
					<>
						<BackupCodes codes={codes} />
						<DialogFooter>
							<DialogClose render={<Button>Já guardei</Button>} />
						</DialogFooter>
					</>
				) : (
					<ConfirmPassword onCodes={setCodes} />
				)}
			</DialogContent>
		</Dialog>
	);
}

function ConfirmPassword({ onCodes }: { onCodes: (codes: string[]) => void }) {
	const generate = useMutation({
		meta: { inlineError: true },
		mutationFn: (value: z.output<typeof schema>) =>
			authCall(authClient.twoFactor.generateBackupCodes(value)),
		onSuccess: ({ backupCodes }) => onCodes(backupCodes),
	});
	const form = useAppForm({
		defaultValues: { password: "" },
		validationLogic: revalidateLogic(),
		validators: { onDynamic: schema },
		onSubmit: ({ value }) => generate.mutateAsync(value),
	});
	return (
		<form.AppForm>
			<form.Form>
				{generate.isError && (
					<Notice tone="danger">{errorMessage(generate.error)}</Notice>
				)}
				<form.AppField name="password">
					{(field) => (
						<field.PasswordField
							label="Confirme sua senha"
							autoComplete="current-password"
						/>
					)}
				</form.AppField>
				<DialogFooter>
					<DialogClose render={<Button variant="outline">Cancelar</Button>} />
					<form.SubmitButton>Gerar códigos</form.SubmitButton>
				</DialogFooter>
			</form.Form>
		</form.AppForm>
	);
}
