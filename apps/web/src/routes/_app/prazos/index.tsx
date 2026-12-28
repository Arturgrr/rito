import { PageHeader } from "@rito/ui/components/page-header";
import { EmptyState } from "@rito/ui/components/states";
import { createFileRoute } from "@tanstack/react-router";
import { ClockAlertIcon } from "lucide-react";

export const Route = createFileRoute("/_app/prazos/")({
	head: () => ({ meta: [{ title: "Prazos · Rito" }] }),
	component: () => (
		<>
			<PageHeader title="Prazos" />
			<EmptyState
				icon={ClockAlertIcon}
				title="Esta tela ainda não está pronta"
			/>
		</>
	),
});
