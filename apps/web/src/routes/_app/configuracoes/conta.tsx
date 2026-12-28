import { Card, CardHeader, CardTitle } from "@rito/ui/components/card";
import { Notice } from "@rito/ui/components/notice";
import { createFileRoute } from "@tanstack/react-router";
import { useMe } from "@/lib/session.ts";
import { ChangePassword } from "./-components/change-password.tsx";
import { RenewBackupCodes } from "./-components/renew-backup-codes.tsx";
import { Sessions } from "./-components/sessions.tsx";

export const Route = createFileRoute("/_app/configuracoes/conta")({
	head: () => ({ meta: [{ title: "Conta · Rito" }] }),
	component: Account,
});

function Account() {
	const me = useMe();
	return (
		<>
			{!me.emailConfigured && (
				<Notice tone="warning" title="O Rito ainda não envia e-mails">
					Avisos por e-mail e o link de “Esqueci a senha” não vão chegar. Peça a
					quem instalou o Rito para configurar o envio.
				</Notice>
			)}
			<Card>
				<CardHeader>
					<CardTitle>Seus dados</CardTitle>
				</CardHeader>
				<dl className="grid gap-4 sm:grid-cols-2">
					{[
						["Nome", me.user.name],
						["E-mail", me.user.email],
						["Escritório", me.tenant?.name],
					].map(([label, value]) => (
						<div key={label} className="min-w-0">
							<dt className="text-muted-foreground text-sm">{label}</dt>
							<dd className="break-words">{value}</dd>
						</div>
					))}
				</dl>
			</Card>
			<Card>
				<CardHeader>
					<CardTitle description="Ao trocar, os outros aparelhos saem da conta e os agentes de IA são desconectados.">
						Senha
					</CardTitle>
					<ChangePassword />
				</CardHeader>
			</Card>
			<Card>
				<CardHeader>
					<CardTitle description="Servem para entrar quando você estiver sem o celular.">
						Códigos reserva
					</CardTitle>
					<RenewBackupCodes />
				</CardHeader>
			</Card>
			<Sessions />
		</>
	);
}
