import { PageHeader } from "@rito/ui/components/page-header";
import { EmptyState } from "@rito/ui/components/states";
import { createFileRoute } from "@tanstack/react-router";
import { WalletIcon } from "lucide-react";

export const Route = createFileRoute("/_app/financeiro/")({
	head: () => ({ meta: [{ title: "Financeiro · Rito" }] }),
	component: () => (
		<>
			<PageHeader title="Financeiro" />
			<EmptyState icon={WalletIcon} title="Esta tela ainda não está pronta" />
		</>
	),
});
