import { PageHeader } from "@rito/ui/components/page-header";
import { EmptyState } from "@rito/ui/components/states";
import { createFileRoute, Outlet } from "@tanstack/react-router";
import { LockIcon } from "lucide-react";
import { useMe } from "@/lib/session.ts";

export const Route = createFileRoute("/_app/financeiro")({
	head: () => ({ meta: [{ title: "Financeiro · Rito" }] }),
	component: Finance,
});

function Finance() {
	const { role } = useMe();
	if (role === "owner" || role === "admin") return <Outlet />;
	return (
		<>
			<PageHeader title="Financeiro" />
			<EmptyState
				icon={LockIcon}
				title="Seu acesso não inclui o financeiro"
				description="Só quem administra o escritório vê honorários, pagamentos e despesas."
			/>
		</>
	);
}
