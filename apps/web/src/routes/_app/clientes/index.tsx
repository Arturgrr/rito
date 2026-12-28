import { PageHeader } from "@rito/ui/components/page-header";
import { EmptyState } from "@rito/ui/components/states";
import { createFileRoute } from "@tanstack/react-router";
import { UsersIcon } from "lucide-react";

export const Route = createFileRoute("/_app/clientes/")({
	head: () => ({ meta: [{ title: "Clientes · Rito" }] }),
	component: () => (
		<>
			<PageHeader title="Clientes" />
			<EmptyState icon={UsersIcon} title="Esta tela ainda não está pronta" />
		</>
	),
});
