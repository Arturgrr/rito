import { PageHeader } from "@rito/ui/components/page-header";
import { EmptyState } from "@rito/ui/components/states";
import { createFileRoute } from "@tanstack/react-router";
import { NewspaperIcon } from "lucide-react";

export const Route = createFileRoute("/_app/publicacoes/")({
	head: () => ({ meta: [{ title: "Publicações · Rito" }] }),
	component: () => (
		<>
			<PageHeader title="Publicações" />
			<EmptyState
				icon={NewspaperIcon}
				title="Esta tela ainda não está pronta"
			/>
		</>
	),
});
