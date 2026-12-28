import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { QueryView } from "@/components/query-view.tsx";
import { templateQuery } from "../-queries.ts";
import { TemplateEditor } from "./-template-editor.tsx";

export const Route = createFileRoute("/_app/documentos/modelos/$id")({
	head: () => ({ meta: [{ title: "Modelo · Rito" }] }),
	component: Template,
});

function Template() {
	const { id } = Route.useParams();
	const query = useQuery(templateQuery(id));
	return (
		<QueryView query={query}>
			{(template) => <TemplateEditor key={id} current={template} />}
		</QueryView>
	);
}
