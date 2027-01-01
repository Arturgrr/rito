import { PageHeader } from "@rito/ui/components/page-header";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { BackLink } from "@/components/back-link.tsx";
import { QueryView } from "@/components/query-view.tsx";
import { CaseForm } from "../-components/case-form.tsx";
import { caseQuery } from "../-queries.ts";

export const Route = createFileRoute("/_app/casos/$id/editar")({
	head: () => ({ meta: [{ title: "Editar caso · Rito" }] }),
	component: EditCase,
});

function EditCase() {
	const { id } = Route.useParams();
	const current = useQuery(caseQuery(id));
	return (
		<>
			<BackLink to="/casos/$id" params={{ id }}>
				{current.data?.title ?? "Caso"}
			</BackLink>
			<PageHeader title="Editar caso" />
			<QueryView query={current}>
				{(data) => <CaseForm key={data.id} current={data} />}
			</QueryView>
		</>
	);
}
