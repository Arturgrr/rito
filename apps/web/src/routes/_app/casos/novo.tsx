import { PageHeader } from "@rito/ui/components/page-header";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { BackLink } from "@/components/back-link.tsx";
import { QueryView } from "@/components/query-view.tsx";
import { clientQuery } from "../clientes/-queries.ts";
import { CaseForm } from "./-components/case-form.tsx";

export const Route = createFileRoute("/_app/casos/novo")({
	validateSearch: z.object({
		/** Cliente já escolhido. */
		cliente: z.uuid().optional().catch(undefined),
	}),
	head: () => ({ meta: [{ title: "Novo caso · Rito" }] }),
	component: NewCase,
});

function NewCase() {
	const { cliente } = Route.useSearch();
	return (
		<>
			{cliente ? (
				<BackToClient id={cliente} />
			) : (
				<BackLink to="/casos">Casos</BackLink>
			)}
			<PageHeader title="Novo caso" />
			{cliente ? <CaseOf clientId={cliente} /> : <CaseForm />}
		</>
	);
}

function BackToClient({ id }: { id: string }) {
	const client = useQuery(clientQuery(id));
	return (
		<BackLink to="/clientes/$id" params={{ id }}>
			{client.data?.name ?? "Cliente"}
		</BackLink>
	);
}

function CaseOf({ clientId }: { clientId: string }) {
	const client = useQuery(clientQuery(clientId));
	return (
		<QueryView query={client}>
			{({ id, name }) => <CaseForm client={{ value: id, label: name }} />}
		</QueryView>
	);
}
