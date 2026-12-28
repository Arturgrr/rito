import { useQueryClient } from "@tanstack/react-query";
import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { ApiError } from "@/lib/api.ts";
import { safeReturnPath } from "@/lib/return-path.ts";
import { meQuery } from "@/lib/session.ts";
import { EnrollApp, type Enrollment } from "./-components/enroll-app.tsx";
import { EnrollPassword } from "./-components/enroll-password.tsx";
import { SaveBackupCodes } from "./-components/save-backup-codes.tsx";

export const Route = createFileRoute("/_acesso/verificacao-em-duas-etapas")({
	validateSearch: (search): { voltar?: string } =>
		typeof search.voltar === "string" ? { voltar: search.voltar } : {},
	head: () => ({ meta: [{ title: "Verificação em duas etapas · Rito" }] }),
	async beforeLoad({ context: { queryClient }, search, location }) {
		const me = await queryClient
			.ensureQueryData(meQuery)
			.catch((error: unknown) => {
				if (error instanceof ApiError && error.status === 401) {
					throw redirect({ to: "/entrar", search: { voltar: location.href } });
				}
				throw error;
			});
		if (me.twoFactorEnabled) {
			throw redirect({ href: safeReturnPath(search.voltar), replace: true });
		}
	},
	component: Enroll,
});

function Enroll() {
	const { voltar } = Route.useSearch();
	const navigate = useNavigate();
	const queryClient = useQueryClient();
	const [enrollment, setEnrollment] = useState<Enrollment | null>(null);
	const [confirmed, setConfirmed] = useState(false);

	if (!enrollment) return <EnrollPassword onStart={setEnrollment} />;
	if (!confirmed) {
		return (
			<EnrollApp
				enrollment={enrollment}
				onConfirmed={() => setConfirmed(true)}
			/>
		);
	}
	return (
		<SaveBackupCodes
			codes={enrollment.backupCodes}
			onDone={async () => {
				// Só agora: antes, a rota veria a verificação ativa e pularia os códigos.
				queryClient.removeQueries({ queryKey: meQuery.queryKey });
				await navigate({ href: safeReturnPath(voltar), replace: true });
			}}
		/>
	);
}
