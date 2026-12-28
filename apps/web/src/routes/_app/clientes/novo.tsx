import { PageHeader } from "@rito/ui/components/page-header";
import { createFileRoute } from "@tanstack/react-router";
import { BackLink } from "@/components/back-link.tsx";
import { ClientForm } from "./-components/client-form.tsx";

export const Route = createFileRoute("/_app/clientes/novo")({
	head: () => ({ meta: [{ title: "Novo cliente · Rito" }] }),
	component: () => (
		<>
			<BackLink to="/clientes">Clientes</BackLink>
			<PageHeader title="Novo cliente" />
			<ClientForm />
		</>
	),
});
