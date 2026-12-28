import { PageHeader } from "@rito/ui/components/page-header";
import { EmptyState } from "@rito/ui/components/states";
import { createFileRoute } from "@tanstack/react-router";
import { BriefcaseIcon } from "lucide-react";

export const Route = createFileRoute("/_app/casos/")({
	head: () => ({ meta: [{ title: "Casos · Rito" }] }),
	component: () => (
		<>
			<PageHeader title="Casos" />
			<EmptyState
				icon={BriefcaseIcon}
				title="Esta tela ainda não está pronta"
			/>
		</>
	),
});
