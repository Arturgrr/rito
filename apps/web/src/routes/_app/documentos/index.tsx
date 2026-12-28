import { PageHeader } from "@rito/ui/components/page-header";
import { EmptyState } from "@rito/ui/components/states";
import { createFileRoute } from "@tanstack/react-router";
import { FileTextIcon } from "lucide-react";

export const Route = createFileRoute("/_app/documentos/")({
	head: () => ({ meta: [{ title: "Documentos · Rito" }] }),
	component: () => (
		<>
			<PageHeader title="Documentos" />
			<EmptyState icon={FileTextIcon} title="Esta tela ainda não está pronta" />
		</>
	),
});
