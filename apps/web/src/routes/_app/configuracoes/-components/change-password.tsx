import { Button } from "@rito/ui/components/button";
import {
	Dialog,
	DialogClose,
	DialogContent,
	DialogFooter,
	DialogTrigger,
} from "@rito/ui/components/dialog";
import { Notice } from "@rito/ui/components/notice";
import { toast } from "@rito/ui/components/toast";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { z } from "zod";
import { revalidateLogic, useAppForm } from "@/components/form.tsx";
import { errorMessage } from "@/lib/api.ts";
import { authCall, authClient } from "@/lib/auth.ts";
import { newPassword } from "@/lib/credentials.ts";
import { agentsQuery, sessionsQuery } from "../-queries.ts";

const schema = z
	.object({
		currentPassword: z.string().min(1, "Digite sua senha atual."),
		newPassword,
		confirmation: z.string(),
	})
	.refine((value) => value.newPassword === value.confirmation, {
		path: ["confirmation"],
		message: "As duas senhas estão diferentes.",
	});

export function ChangePassword() {
	const [open, setOpen] = useState(false);
	return (
		<Dialog open={open} onOpenChange={setOpen}>
			<DialogTrigger render={<Button variant="outline">Trocar senha</Button>} />
			<DialogContent title="Trocar senha">
				<ChangePasswordForm onDone={() => setOpen(false)} />
			</DialogContent>
		</Dialog>
	);
}

function ChangePasswordForm({ onDone }: { onDone: () => void }) {
	const queryClient = useQueryClient();
	const change = useMutation({
		meta: { inlineError: true },
		mutationFn: ({ currentPassword, newPassword }: z.output<typeof schema>) =>
			authCall(
				authClient.changePassword({
					currentPassword,
					newPassword,
					revokeOtherSessions: true,
				}),
			),
		onSuccess() {
			toast.success(
				"Senha trocada. Os outros aparelhos e os agentes de IA foram desconectados.",
			);
			void queryClient.invalidateQueries({ queryKey: sessionsQuery.queryKey });
			void queryClient.invalidateQueries({ queryKey: agentsQuery.queryKey });
			onDone();
		},
	});
	const form = useAppForm({
		defaultValues: { currentPassword: "", newPassword: "", confirmation: "" },
		validationLogic: revalidateLogic(),
		validators: { onDynamic: schema },
		onSubmit: ({ value }) => change.mutateAsync(value),
	});
	return (
		<form.AppForm>
			<form.Form>
				{change.isError && (
					<Notice tone="danger">{errorMessage(change.error)}</Notice>
				)}
				<form.AppField name="currentPassword">
					{(field) => (
						<field.PasswordField
							label="Senha atual"
							autoComplete="current-password"
						/>
					)}
				</form.AppField>
				<form.AppField name="newPassword">
					{(field) => (
						<field.PasswordField
							label="Senha nova"
							hint="Pelo menos 12 caracteres. Uma frase curta funciona bem."
							autoComplete="new-password"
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
				<DialogFooter>
					<DialogClose render={<Button variant="outline">Cancelar</Button>} />
					<form.SubmitButton>Trocar senha</form.SubmitButton>
				</DialogFooter>
			</form.Form>
		</form.AppForm>
	);
}
