import { PageHeader } from "@rito/ui/components/page-header";
import { EmptyState } from "@rito/ui/components/states";
import { createFileRoute } from "@tanstack/react-router";
import { CalendarIcon } from "lucide-react";

export const Route = createFileRoute("/_app/agenda/")({
	head: () => ({ meta: [{ title: "Agenda · Rito" }] }),
	component: () => (
		<>
			<PageHeader title="Agenda" />
			<EmptyState icon={CalendarIcon} title="Esta tela ainda não está pronta" />
		</>
	),
});
