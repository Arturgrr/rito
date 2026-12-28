import { PageHeader } from "@rito/ui/components/page-header";
import { EmptyState } from "@rito/ui/components/states";
import { createFileRoute } from "@tanstack/react-router";
import { SunIcon } from "lucide-react";

export const Route = createFileRoute("/_app/hoje/")({
	head: () => ({ meta: [{ title: "Hoje · Rito" }] }),
	component: () => (
		<>
			<PageHeader title="Hoje" />
			<EmptyState icon={SunIcon} title="Esta tela ainda não está pronta" />
		</>
	),
});
