import { PageHeader } from "@rito/ui/components/page-header";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { BackLink } from "@/components/back-link.tsx";
import { QueryView } from "@/components/query-view.tsx";
import { ClientForm } from "../-components/client-form.tsx";
import { clientQuery } from "../-queries.ts";

export const Route = createFileRoute("/_app/clientes/$id/editar")({
	head: () => ({ meta: [{ title: "Editar cliente · Rito" }] }),
	component: EditClient,
});

function EditClient() {
	const { id } = Route.useParams();
	const client = useQuery(clientQuery(id));
	return (
		<>
			<BackLink to="/clientes/$id" params={{ id }}>
				{client.data?.name ?? "Cliente"}
			</BackLink>
			<PageHeader title="Editar cliente" />
			<QueryView query={client}>
				{(data) => <ClientForm key={data.id} client={data} />}
			</QueryView>
		</>
	);
}
